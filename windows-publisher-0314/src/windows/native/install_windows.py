"""Install only into the current Windows user's local app data and HKCU registry."""
import sys,os,json,shutil,hashlib,base64,uuid,datetime,winreg
from pathlib import Path
from common import *
from winipc import initialize,secure_root
HERE=Path(__file__).resolve().parent
PACKAGE=HERE.parent
REGKEY=r'Software\Google\Chrome\NativeMessagingHosts\art.yingxu.publisher'

def install():
    ensure(sys.platform=='win32' and sys.maxsize>2**32,'This package requires 64-bit Windows 10 or 11')
    ensure(not ROOT.is_symlink() and not ROOT.is_junction(),'安装路径不可重定向')
    source=PACKAGE/'extension'
    cfg=json.loads((source/'manifest.json').read_text(encoding='utf-8'))
    ensure(cfg['version']==VERSION and cfg.get('key'),'Windows 扩展包不完整')
    extid=''.join(chr(97+int(k,16)) for k in hashlib.sha256(base64.b64decode(cfg['key'],validate=True)).hexdigest()[:32])
    origin='chrome-extension://'+extid+'/'
    if (ROOT/'pipe-key').exists():
        try:ensure(not request({'op':'status'})['busy'],'有发布任务执行中，请等待结束后升级')
        except ValueError as e:
            if '未连接' not in str(e):raise
    ROOT.mkdir(parents=True,exist_ok=True)
    initialize(ROOT)
    backup=private(ROOT/'backups'/datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f'))
    for name in ('extension','native','origin','mcp-config.json','codex-config.toml','installed-build.json','native-host.json'):
        p=ROOT/name
        if p.is_dir():shutil.copytree(p,backup/name)
        elif p.exists():shutil.copy2(p,backup/name)
    for view in (winreg.KEY_WOW64_32KEY,winreg.KEY_WOW64_64KEY):
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER,REGKEY,0,winreg.KEY_READ|view) as k:
                prior=winreg.QueryValueEx(k,'')[0]
            save(backup/('registry-'+str(view)+'.json'),dict(path=prior))
        except FileNotFoundError:pass
    runtime=ROOT/'runtimes/python-3.13.17'
    runtime_info=json.loads((PACKAGE/'runtime/runtime.json').read_text(encoding='utf-8'))
    archive=PACKAGE/'runtime/python-embed.zip'
    ensure(hashlib.sha256(archive.read_bytes()).hexdigest()==runtime_info['sha256'],'运行组件校验失败')
    import zipfile
    with zipfile.ZipFile(archive) as z:
        ensure(z.testzip() is None,'运行组件损坏')
        for info in z.infolist():
            p=Path(info.filename)
            ensure(not p.is_absolute() and '..' not in p.parts and len(p.parts)==1,'运行组件含无效路径')
            raw=z.read(info)
            dest=runtime/p
            if dest.exists():ensure(dest.read_bytes()==raw,'已安装的运行组件有变更，未覆盖')
            else:runtime.mkdir(parents=True,exist_ok=True);dest.write_bytes(raw)
    launcher=(PACKAGE/'native/host_launcher.exe').read_bytes()
    exe=ROOT/'launchers'/('host-'+hashlib.sha256(launcher).hexdigest()[:16]+'.exe')
    exe.parent.mkdir(exist_ok=True)
    if exe.exists():ensure(exe.read_bytes()==launcher,'本机启动器不匹配')
    else:exe.write_bytes(launcher)
    native=private(ROOT/'native')
    for name in ('common.py','host.py','agent_mcp.py','call.py','winipc.py','bootstrap.py'):
        p=native/name
        pending=native/('.'+name+'.pending')
        pending.write_bytes((HERE/name).read_bytes());os.replace(pending,p)
    staged=ROOT/('.extension-'+uuid.uuid4().hex)
    shutil.copytree(source,staged)
    old=ROOT/('.previous-'+uuid.uuid4().hex)
    if DEPLOYED.exists():DEPLOYED.rename(old)
    try:staged.rename(DEPLOYED)
    except Exception:
        if old.exists():old.rename(DEPLOYED)
        raise
    if old.exists():shutil.rmtree(old)
    save(ROOT/'native-host.json',dict(name='art.yingxu.publisher',description='映序本机短视频发布',type='stdio',path=str(exe),allowed_origins=[origin]))
    for view in (winreg.KEY_WOW64_32KEY,winreg.KEY_WOW64_64KEY):
        with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER,REGKEY,0,winreg.KEY_SET_VALUE|view) as k:
            winreg.SetValueEx(k,'',0,winreg.REG_SZ,str(ROOT/'native-host.json'))
    (ROOT/'origin').write_text(origin,encoding='utf-8')
    command=str(runtime/'python.exe')
    args=['-I','-B',str(native/'bootstrap.py'),'agent']
    save(ROOT/'mcp-config.json',{'mcpServers':{'yingxu-local-publisher':{'command':command,'args':args}}})
    toml='[mcp_servers.yingxu-local-publisher]\ncommand = '+json.dumps(command)+'\nargs = '+json.dumps(args)+'\n'
    (ROOT/'codex-config.toml').write_text(toml,encoding='utf-8')
    save(STAMP,dict(version=VERSION,sha256=build_digest(DEPLOYED,native)))
    secure_root(ROOT)
    print('Installed Yingxu 0.3.14 for the current Windows user.')
    print('Chrome extension folder:',DEPLOYED)
    print('MCP configuration:',ROOT/'mcp-config.json')
    print('Codex configuration:',ROOT/'codex-config.toml')
    print('Extension ID:',extid)
    print('Backup:',backup)

if __name__=='__main__':install()

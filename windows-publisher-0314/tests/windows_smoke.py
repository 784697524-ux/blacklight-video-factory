"""Real Windows install, named-pipe and Chrome native-messaging acceptance tests.
All media and receipts are synthetic. No social site is contacted.
"""
import os,sys,json,uuid,subprocess,struct,time,hashlib,tempfile,zipfile,base64,shutil,threading
from pathlib import Path
WIN=Path(__file__).resolve().parents[1]/'src/windows'
QA=Path(__file__).resolve().parents[1]/'qa'
QA.mkdir(exist_ok=True)
assert sys.platform=='win32'
real_local=os.environ['LOCALAPPDATA']
os.environ.setdefault('PLAYWRIGHT_BROWSERS_PATH',str(Path(real_local)/'ms-playwright'))
home=Path(tempfile.mkdtemp(prefix='Yingxu test 测试 '))
local=home/'local user data'
env=dict(os.environ,LOCALAPPDATA=str(local),YX_INSTALL_TEST='1',PYTHONDONTWRITEBYTECODE='1')
root=local/'YingxuPublisher'
R=[]
def installed():
 p=subprocess.run(['cmd.exe','/d','/c',str(WIN/'Install-Windows.cmd')],env=env,capture_output=True,timeout=90)
 if p.returncode:raise AssertionError(p.stdout.decode('utf-8','replace')+'\n'+p.stderr.decode('utf-8','replace'))
 return p.stdout.decode('utf-8','replace')
def config():return json.loads((root/'mcp-config.json').read_text(encoding='utf-8'))['mcpServers']['yingxu-local-publisher']
def invoke(name,arguments={}):
 c=config()
 packets=[dict(jsonrpc='2.0',id=1,method='initialize',params=dict(protocolVersion='2025-06-18',capabilities={},clientInfo=dict(name='windows-test',version='1'))),dict(jsonrpc='2.0',id=2,method='tools/call',params=dict(name=name,arguments=arguments))]
 p=subprocess.run([c['command']]+c['args'],input=b''.join(json.dumps(s).encode()+b'\n' for s in packets),capture_output=True,env=env,timeout=35)
 assert p.returncode==0,p.stderr.decode('utf-8','replace')
 replies=[json.loads(s) for s in p.stdout.splitlines()]
 assert replies[0]['result']['serverInfo']['version']=='0.3.14'
 res=replies[1]['result']
 assert not res.get('isError'),res
 return json.loads(res['content'][0]['text'])

installed()
assert (root/'extension/manifest.json').is_file()
origin=(root/'origin').read_text(encoding='utf-8')
assert origin.startswith('chrome-extension://')
key=(root/'pipe-key').read_bytes();assert len(key)==32
assert json.loads((root/'installed-build.json').read_text())['version']=='0.3.14'
cfg=config();assert str(root) in cfg['command'] and '-I' in cfg['args']
import winreg
for view in (winreg.KEY_WOW64_32KEY,winreg.KEY_WOW64_64KEY):
 with winreg.OpenKey(winreg.HKEY_CURRENT_USER,r'Software\Google\Chrome\NativeMessagingHosts\art.yingxu.publisher',0,winreg.KEY_READ|view) as k:assert Path(winreg.QueryValueEx(k,'')[0])==root/'native-host.json'
R.append('Clean install with spaces and Chinese paths, HKCU 32/64 registration, isolated runtime')
assert invoke('publication_status')['connected'] is False

host=json.loads((root/'native-host.json').read_text(encoding='utf-8'))
p=subprocess.Popen([host['path'],origin,'--parent-window=0'],env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
def recv():
 head=p.stdout.read(4);assert len(head)==4,p.stderr.read().decode('utf-8','replace')
 return json.loads(p.stdout.read(struct.unpack('<I',head)[0]))
def rpc(op,**kw):
 raw=json.dumps(dict(op=op,seq=7,**kw),ensure_ascii=False).encode('utf-8')
 p.stdin.write(struct.pack('<I',len(raw))+raw);p.stdin.flush()
 reply=recv();assert reply.get('ok'),reply
 return reply['data']
try:
 assert recv()['version']=='0.3.14'
 rpc('ready',version='0.3.14',windowId=17,paused=False)
 assert invoke('publication_status')['can_start'] is True
 R.append('Native executable launcher, binary stdio, authenticated named-pipe MCP handshake')
 # Test auth denial with a separate trusted test process, without exposing the actual key.
 code="from multiprocessing.connection import Client\nimport sys\ntry:Client(sys.argv[1],family='AF_PIPE',authkey=b'x'*32)\nexcept Exception:print('rejected')"
 address=r'\\.\pipe\yingxu-publisher-'+hashlib.sha256(str(root.resolve()).casefold().encode()).hexdigest()[:24]
 bad=subprocess.run([sys.executable,'-c',code,address],env=env,capture_output=True,text=True,timeout=10)
 assert 'rejected' in bad.stdout
 assert invoke('publication_status')['connected']
 R.append('Wrong pipe authentication is rejected without interrupting the bridge')
 media=home/'synthetic.mp4';media.write_bytes(b'\x00\x00\x00\x18ftypmp42'+b'x'*1049000)
 k=str(uuid.uuid4())
 args=dict(id=k,video=str(media),platforms=['douyin','kuaishou','wechat','bilibili'],title='Synthetic 测试\nline',description='Fixture only',confirm_publish=True)
 job=invoke('publish_video',args);assert job['phase']=='running'
 notice=recv();assert notice['type']=='job' and notice['job']['platforms']==args['platforms']
 run=notice['run']
 part=base64.b64decode(rpc('chunk',run=run,id=k,slot='video',offset=0));assert len(part)==512*1024
 # An installer must refuse active jobs without changing the registered extension.
 old=(root/'installed-build.json').read_bytes()
 refuse=subprocess.run(['cmd.exe','/d','/c',str(WIN/'Install-Windows.cmd')],env=env,capture_output=True,timeout=35)
 assert refuse.returncode!=0
 assert (root/'installed-build.json').read_bytes()==old
 for platform in args['platforms']:
  for state in ('loading','prepared','intent','submitted'):
   rpc('receipt',run=run,id=k,platform=platform,data=dict(platform=platform,state=state))
  rpc('result',run=run,id=k,platform=platform,data=dict(state='matched',review='unknown',visibility='unknown',detail='Synthetic fixture'))
 rpc('done',run=run,id=k)
 first=invoke('publication_status',dict(id=k))['job']
 assert first['phase']=='finished' and len(first['receipts'])==4
 assert invoke('publish_video',args)['phase']=='finished'
 assert invoke('publication_status',dict(id=k))['job']['history']==first['history']
 fallback=subprocess.run([cfg['command']]+cfg['args'][:-1]+['call'],input=json.dumps(dict(name='publication_status',arguments=dict(id=k))).encode('utf-8'),capture_output=True,env=env,timeout=35)
 assert fallback.returncode==0,fallback.stderr.decode('utf-8','replace')
 assert json.loads(fallback.stdout)['job']['title']==args['title']
 R.append('Four-platform parameters, chunk streaming, persistent receipts, once-only command and busy-install refusal')
 R.append('Fallback stdio client preserves UTF-8 Chinese text and newline characters')
 # Only query messages may follow a completed submit. No media transfer or submit replay.
 q=invoke('query_publications',dict(id=k,platforms=['bilibili']))
 msg=recv();assert msg['job']['action']=='query' and msg['job']['platforms']==['bilibili']
 rpc('result',run=msg['run'],id=k,platform='bilibili',data=dict(state='unknown',detail='Synthetic query'))
 rpc('done',run=msg['run'],id=k)
 R.append('Read-only query returns through the same bridge without starting another publish')
finally:
 p.stdin.close();p.wait(timeout=10)
 if p.returncode:raise AssertionError(p.stderr.read().decode('utf-8','replace'))

records={f.name:f.read_bytes() for f in (root/'jobs').glob('*.json')}
installed()
assert (root/'pipe-key').read_bytes()==key
assert {f.name:f.read_bytes() for f in (root/'jobs').glob('*.json')}==records
assert len(list((root/'backups').glob('*/extension/manifest.json')))==1
R.append('Upgrade retains extension ID, authentication key and task records')

# A real Chrome-for-Testing process starts the installed native messaging executable.
# Only an isolated browser profile is used. The extension never receives a post task.
from playwright.sync_api import sync_playwright
os.environ['LOCALAPPDATA']=str(local)
try:
 with sync_playwright() as pw:
  ctx=pw.chromium.launch_persistent_context(str(home/'isolated chrome'),channel='chromium',headless=True,args=['--disable-extensions-except='+str(root/'extension'),'--load-extension='+str(root/'extension')])
  worker=ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker')
  assert worker.url.startswith(origin),worker.url
  page=ctx.new_page();page.goto(origin+'panel.html')
  page.wait_for_function("document.querySelector('#status').textContent.includes('已绑定')",timeout=20000)
  s=invoke('publication_status');assert s['connected'] and s['version_match'] and s['can_start']
  page.screenshot(path=str(QA/'windows-chrome.png'))
  # Reopening the panel does not cause another task to run.
  page.reload();page.wait_for_timeout(300)
  assert {f.name:f.read_bytes() for f in (root/'jobs').glob('*.json')}==records
  ctx.close()
 R.append('Real isolated Chromium extension -> registered native EXE -> Windows named pipe -> local MCP, reconnect and no task replay')
finally:os.environ['LOCALAPPDATA']=real_local

tested={p.relative_to(WIN).as_posix():hashlib.sha256(p.read_bytes()).hexdigest() for group in ('native','extension') for p in (WIN/group).iterdir() if p.is_file()}
tested['Install-Windows.cmd']=hashlib.sha256((WIN/'Install-Windows.cmd').read_bytes()).hexdigest()
report=dict(status='passed',os=sys.platform,python=sys.version.split()[0],runtime='embedded Python 3.13.17',version='0.3.14',checks=R,real_platform_posts=0,tested_files=tested)
(QA/'windows-verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=True,indent=2))

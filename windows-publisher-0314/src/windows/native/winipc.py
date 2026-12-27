"""Windows named-pipe IPC. JSON bytes only, per-user authentication, no TCP listener."""
import os,sys,json,time,hashlib,threading,subprocess,csv,io,contextlib
from pathlib import Path
from multiprocessing.connection import Listener,Client

def sid():
    raw=subprocess.check_output(['whoami','/user','/fo','csv','/nh'],creationflags=0x08000000)
    import re
    found=re.findall(rb'S-1-\d+(?:-\d+)+',raw)
    if len(found)!=1:raise RuntimeError('Cannot identify current Windows user')
    return found[0].decode('ascii')

def secure_root(root):
    root.mkdir(parents=True,exist_ok=True)
    if root.is_symlink() or root.is_junction():raise ValueError('Install directory is redirected')
    current=sid()
    # Protect the root once. New descendants inherit this user-only ACL.
    # Applying inheritable-only ACEs directly to files would deny their owner.
    p=subprocess.run(['icacls',str(root),'/inheritance:r','/grant:r','*'+current+':(OI)(CI)F','/Q'],
                     stdout=subprocess.PIPE,stderr=subprocess.PIPE,creationflags=0x08000000)
    if p.returncode:raise RuntimeError('Cannot protect local publisher directory')
    return current

def address(root):
    # Case-fold the Windows path. Two accounts use distinct private roots.
    return r'\\.\pipe\yingxu-publisher-'+hashlib.sha256(str(root.resolve()).casefold().encode('utf-8')).hexdigest()[:24]

def key(root):
    p=root/'pipe-key'
    if p.is_symlink():raise ValueError('Invalid local authentication file')
    value=p.read_bytes()
    if len(value)!=32:raise ValueError('Invalid local authentication file')
    return value

def initialize(root):
    secure_root(root)
    p=root/'pipe-key'
    if not p.exists():
        try:
            with p.open('xb') as f:f.write(os.urandom(32))
        except FileExistsError:pass
    key(root)

def exchange(root,data):
    try:
        conn=Client(address(root),family='AF_PIPE',authkey=key(root))
    except (FileNotFoundError,ConnectionRefusedError,OSError) as e:
        raise ValueError('本机扩展未连接，请打开 Chrome 的映序扩展并检查安装') from e
    with conn:
        conn.send_bytes(json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode('utf-8'))
        if not conn.poll(25):raise TimeoutError('本机通信超时，请查原任务，不要重复投稿')
        response=json.loads(conn.recv_bytes(1048576))
        if not response.get('ok'):raise ValueError(response.get('error','本机通信失败'))
        return response['data']

class Server:
    def __init__(self,root,handler,guard):
        self.listener=Listener(address(root),family='AF_PIPE',authkey=key(root))
        self.handler,self.guard=handler,guard
        self.closed=False
    def serve(self):
        while not self.closed:
            try:conn=self.listener.accept()
            except (OSError,EOFError):
                if self.closed:return
                continue
            except Exception:
                continue  # Authentication failure must not stop a running task.
            threading.Thread(target=self.handle,args=(conn,),daemon=True).start()
    def handle(self,conn):
        with conn:
            try:
                if not conn.poll(10):return
                msg=json.loads(conn.recv_bytes(102400))
                with self.guard:data=self.handler(msg)
                reply={'ok':True,'data':data}
            except Exception as e:reply={'ok':False,'error':str(e)[:360]}
            try:conn.send_bytes(json.dumps(reply,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode('utf-8'))
            except (OSError,EOFError):pass
    def start(self):threading.Thread(target=self.serve,daemon=True).start()
    def close(self):
        self.closed=True
        self.listener.close()

@contextlib.contextmanager
def host_lock(path):
    import msvcrt
    with path.open('a+b') as f:
        if f.tell()==0:f.write(b'\0');f.flush()
        for _ in range(40):
            try:f.seek(0);msvcrt.locking(f.fileno(),msvcrt.LK_NBLCK,1);break
            except OSError:time.sleep(.1)
        else:raise RuntimeError('本机已有发布扩展连接')
        try:yield
        finally:f.seek(0);msvcrt.locking(f.fileno(),msvcrt.LK_UNLCK,1)

def binary_stdio():
    import msvcrt
    for stream in (sys.stdin,sys.stdout):
        msvcrt.setmode(stream.fileno(),os.O_BINARY)
        stream.reconfigure(encoding='utf-8',newline='\n')

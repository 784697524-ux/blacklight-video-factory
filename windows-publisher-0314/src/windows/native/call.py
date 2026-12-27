"""Single-call stdio MCP client for local agents without automatic tool discovery."""
from common import *
import subprocess, sys
def invoke(name,params):
    def msg(method,id=None,**kwargs):
        d=dict(jsonrpc='2.0',method=method,params=kwargs)
        if id is not None:d['id']=id
        return dumps(d)+b'\n'
    with subprocess.Popen([sys.executable,'-I','-B',str(pathlib.Path(__file__).with_name('bootstrap.py')),'agent'],stdin=subprocess.PIPE,stdout=subprocess.PIPE) as proc:
        proc.stdin.write(msg('initialize',1,protocolVersion='2025-06-18',capabilities={},clientInfo={'name':'local-skill','version':VERSION}));proc.stdin.flush()
        ensure('result' in json.loads(proc.stdout.readline()),'本机 MCP 初始化失败')
        out,_=proc.communicate(msg('notifications/initialized')+msg('tools/call',2,name=name,arguments=params),timeout=90)
        reply=json.loads(out)['result']
        ensure(not reply.get('isError'),reply['content'][0]['text'])
        return json.loads(reply['content'][0]['text'])
if __name__=='__main__':
    incoming=json.load(sys.stdin)
    print(json.dumps(invoke(incoming['name'],incoming.get('arguments',{})),ensure_ascii=False))

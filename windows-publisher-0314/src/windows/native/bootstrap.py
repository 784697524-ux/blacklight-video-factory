"""Enter the standard-library-only publisher from the isolated embedded runtime."""
import sys,runpy
from pathlib import Path
native=Path(__file__).resolve().parent
sys.path.insert(0,str(native))
target=sys.argv[1] if len(sys.argv)>1 else 'install'
if target not in ('install','host','agent','call'):raise SystemExit('Unsupported entry')
if target=='install':
    for stream in (sys.stdout,sys.stderr):stream.reconfigure(encoding='utf-8',errors='replace')
sys.argv=[str(native/({'install':'install_windows.py','host':'host.py','agent':'agent_mcp.py','call':'call.py'}[target]))]+sys.argv[2:]
if target!='install':
    from winipc import binary_stdio
    binary_stdio()
runpy.run_path(sys.argv[0],run_name='__main__')

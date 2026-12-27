#define UNICODE
#define _UNICODE
#include <windows.h>
#include <shellapi.h>
#include <wchar.h>

/* A native executable so Chrome can start Python without a shell or console. */
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE previous,PWSTR unused,int show) {
    WCHAR root[32768],python[32768],script[32768],command[65536];
    DWORD len=GetModuleFileNameW(NULL,root,32768);
    if(!len||len>=32768)return 11;
    WCHAR *last=wcsrchr(root,L'\\');if(!last)return 12;*last=0;
    last=wcsrchr(root,L'\\');if(!last)return 13;*last=0;
    int argc=0;LPWSTR *argv=CommandLineToArgvW(GetCommandLineW(),&argc);
    if(!argv||argc<2)return 14;
    if(wcsncmp(argv[1],L"chrome-extension://",19)!=0||wcschr(argv[1],L'\"'))return 15;
    if(swprintf_s(python,32768,L"%ls\\runtimes\\python-3.13.17\\python.exe",root)<0)return 16;
    if(swprintf_s(script,32768,L"%ls\\native\\bootstrap.py",root)<0)return 17;
    if(swprintf_s(command,65536,L"\"%ls\" -I -B \"%ls\" host \"%ls\"",python,script,argv[1])<0)return 18;
    LocalFree(argv);
    STARTUPINFOW si={0};PROCESS_INFORMATION pi={0};si.cb=sizeof(si);
    si.dwFlags=STARTF_USESTDHANDLES;
    si.hStdInput=GetStdHandle(STD_INPUT_HANDLE);
    si.hStdOutput=GetStdHandle(STD_OUTPUT_HANDLE);
    si.hStdError=GetStdHandle(STD_ERROR_HANDLE);
    if(!CreateProcessW(python,command,NULL,NULL,TRUE,CREATE_NO_WINDOW,NULL,root,&si,&pi))return 19;
    CloseHandle(pi.hThread);WaitForSingleObject(pi.hProcess,INFINITE);
    DWORD code=20;GetExitCodeProcess(pi.hProcess,&code);CloseHandle(pi.hProcess);
    return (int)code;
}

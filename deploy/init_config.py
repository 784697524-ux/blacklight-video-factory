#!/usr/bin/env python3
"""Generate distinct tokens locally, never overwrite an existing configuration."""
import os,secrets
from pathlib import Path
base=Path(__file__).resolve().parent
path=base/'.env'
payload='BLACKLIGHT_OPERATOR_TOKEN='+secrets.token_urlsafe(48)+'\nBLACKLIGHT_WORKER_TOKEN='+secrets.token_urlsafe(48)+'\nBLACKLIGHT_LOCAL_PORT=8765\n'
try:
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
except FileExistsError:
    print("已有 .env；未覆盖、未轮换现有凭据。")
else:
    with os.fdopen(fd,'w') as f:f.write(payload)
    print("已生成 deploy/.env（权限 600），请在服务器本地读取并分别配置，不要上传到 GitHub。")

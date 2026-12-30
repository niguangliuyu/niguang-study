import argparse
import json
import sys
from pack import tr
from client import upload

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description=tr('上传一份 CodexView 到已配对手机', "Upload a CodexView package to paired phones"))
    parser.add_argument('package')
    args = parser.parse_args()
    try:
        print(json.dumps(upload(args.package), ensure_ascii=False))
    except Exception as error:
        print(json.dumps({'status': 'upload_failed', 'reason': str(error)}, ensure_ascii=False))
        raise SystemExit(1)

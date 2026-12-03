#!/bin/sh
# 元素屏蔽服务（ebd.py，端口 8892）自愈
# 用法: sh ebd-ensure.sh [start|stop|ensure|status]

DIR=/var/minis/shared/element-blocker
PIDF=/tmp/ebd.pid
LOG=/tmp/ebd.log

alive() {
  curl -s --noproxy '*' --max-time 2 -o /dev/null http://127.0.0.1:8892/health 2>/dev/null
}

start() {
  if alive; then echo "already alive"; return 0; fi
  cd "$DIR" || exit 1
  setsid nohup python3 ebd.py >>"$LOG" 2>&1 </dev/null &
  echo $! > "$PIDF"
  i=0
  while [ $i -lt 20 ]; do
    sleep 0.3
    if alive; then echo "started"; return 0; fi
    i=$((i+1))
  done
  echo "start failed"
  return 1
}

stop() {
  # 进程 cwd 在 element-blocker，cmdline 是 `python3 ebd.py`，只能按 ebd.py 匹配
  pkill -f 'ebd\.py' 2>/dev/null
  rm -f "$PIDF"
  echo "stopped"
}

case "$1" in
  start)  start ;;
  stop)   stop ;;
  status) if alive; then echo up; else echo down; fi ;;
  *)      alive && echo "ok (up)" || start ;;
esac

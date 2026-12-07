#!/bin/sh
# 웹(3000)·게이트웨이(8000)를 GSMSV HTTPS 중계와 이 서버 안에서만 받게 한다 (spec §11)
# 같은 내부망의 다른 VM이 평문 HTTP로 직접 붙는 걸 막는다. 중계 IP가 바뀌면 PROXY_IP만 고친다
# 사용: sudo PROXY_IP=10.0.0.117 sh deploy/firewall.sh   (여러 번 실행해도 규칙이 겹치지 않음)
set -eu
PROXY_IP="${PROXY_IP:-10.0.0.117}"
iptables -N SERAPI 2>/dev/null || iptables -F SERAPI
iptables -A SERAPI -s 127.0.0.1 -j RETURN
iptables -A SERAPI -s "$PROXY_IP" -j RETURN
iptables -A SERAPI -j DROP
iptables -C INPUT -p tcp -m multiport --dports 3000,8000 -j SERAPI 2>/dev/null ||
  iptables -I INPUT -p tcp -m multiport --dports 3000,8000 -j SERAPI

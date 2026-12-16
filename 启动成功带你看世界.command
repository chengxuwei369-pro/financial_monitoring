#!/bin/zsh -f
# Finder may start Terminal in the user's home directory.
setopt pipefail
cd -- "${0:A:h}" || exit 1

fail() {
  print -u2 -r -- "$1"
  exit 1
}

port=${PORT:-8787}
[[ $port == <1024-65535> && $port != 0* ]] || fail 'PORT 需要是 1024 至 65535 之间的端口号。'
wifi_device=$(LC_ALL=C /usr/sbin/networksetup -listallhardwareports | /usr/bin/awk '
  /^Hardware Port: / { wifi = /Wi-Fi|AirPort/ }
  wifi && /^Device: / { print $2; exit }
')
[[ -n $wifi_device ]] || fail '找不到 Wi-Fi 网卡。请先打开 Mac 的 Wi-Fi。'
wifi_ip=$(/usr/sbin/ipconfig getifaddr "$wifi_device" 2>/dev/null)
[[ $wifi_ip == 10.* || $wifi_ip == 192.168.* || $wifi_ip == 172.<16-31>.* ]] ||
  fail '未取得可用的 Wi-Fi 局域网地址。请连接可信的家庭 Wi-Fi 后重试。'
phone_url="http://$wifi_ip:$port/"

is_jinheng() {
  # Check the actual Wi-Fi address. A localhost-only server cannot serve a phone.
  /usr/bin/curl -q --noproxy '*' -fs --max-time 2 "$phone_url" |
    /usr/bin/cmp -s public/index.html -
}

show_phone() {
  print -r -- "手机与 Mac 连同一 Wi-Fi，在手机浏览器打开 $phone_url"
  local png="$PWD/preview/phone-qr.png"
  if ! /usr/bin/xcode-select -p >/dev/null 2>&1 || [[ ! -x /usr/bin/swift ]]; then
    print -u2 '生成二维码需要 Apple 命令行工具（xcode-select --install）。可直接使用上面的网址。'
    return
  fi
  if /bin/mkdir -p preview && /usr/bin/swift scripts/phone-qr.swift "$phone_url" "$png"; then
    print -r -- "二维码已核验，文件位于 $png"
    if [[ -t 1 ]]; then /usr/bin/open -a Preview "$png"; fi
  else
    print -u2 '二维码更新失败。请勿扫描旧文件，请使用上面的手机网址。'
  fi
}

if /usr/sbin/lsof -nP -iTCP:"$port" -sTCP:LISTEN -t >/dev/null 2>&1; then
  is_jinheng || fail "端口 $port 已占用，或原服务仅限本机。请检查原服务，未启动第二个服务。"
  print '成功带你看世界已在运行，正在更新手机入口。请保留原服务窗口。'
  show_phone
  exit 0
fi

node_bin=''
for candidate in "${NVM_DIR:-$HOME/.nvm}"/versions/node/v24.*/bin/node(NnOn) \
    "${commands[node]:-}" /opt/homebrew/bin/node /usr/local/bin/node; do
  if [[ -x $candidate ]] && "$candidate" -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)'; then
    node_bin=$candidate
    break
  fi
done
[[ -n $node_bin ]] || fail '未找到 Node.js 24 或更高版本。请安装 Node.js 24 后再双击启动。'
node_args=()
[[ -f .env ]] && node_args+=(--env-file=.env)

# Keep Node in the foreground. Only the readiness check runs in the background.
print '正在启动成功带你看世界。请保留这个窗口，按 Control+C 可停止服务。'
(
  for attempt in {1..30}; do
    /bin/sleep 0.3
    if is_jinheng; then
      show_phone
      exit 0
    fi
  done
  print -u2 '未能验证 Wi-Fi 入口，未更新二维码。请检查上面的启动信息及 Mac 局域网权限。'
) &
export HOST=0.0.0.0 PORT=$port
exec "$node_bin" "${node_args[@]}" server.mjs

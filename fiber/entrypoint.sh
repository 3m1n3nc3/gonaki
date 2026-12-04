#!/bin/sh
# Prepares Gonaki's node directory, then starts fnn through the upstream entrypoint.
set -eu

base_dir=${FIBER_HOME:-/fiber}

if [ -z "${RPC_BISCUIT_PUBLIC_KEY:-}" ]; then
    echo "RPC_BISCUIT_PUBLIC_KEY is required: the API reaches this node over the private network." >&2
    exit 1
fi
if [ ! -f "$base_dir/ckb/key" ] && [ -z "${GONAKI_CKB_SECRET_KEY:-}" ]; then
    echo "GONAKI_CKB_SECRET_KEY is required the first time the node starts." >&2
    exit 1
fi

mkdir -p "$base_dir/ckb"
if [ ! -f "$base_dir/ckb/key" ]; then
    (umask 077 && printf '%s\n' "${GONAKI_CKB_SECRET_KEY#0x}" > "$base_dir/ckb/key")
fi
unset GONAKI_CKB_SECRET_KEY

cp /usr/local/share/gonaki/config.yml "$base_dir/config.yml"

export RPC_LISTENING_ADDR="${RPC_LISTENING_ADDR:-[::]:8227}"
if [ -n "${GONAKI_PUBLIC_HOST:-}" ]; then
    export FIBER_ANNOUNCED_ADDRS="${FIBER_ANNOUNCED_ADDRS:-/dns4/$GONAKI_PUBLIC_HOST/tcp/443/wss}"
    export FIBER_ANNOUNCE_LISTENING_ADDR="${FIBER_ANNOUNCE_LISTENING_ADDR:-false}"
fi

exec /usr/local/bin/docker-entrypoint.sh fnn -d "$base_dir" -c "$base_dir/config.yml"

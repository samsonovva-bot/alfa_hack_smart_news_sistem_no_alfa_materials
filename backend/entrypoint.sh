#!/bin/bash
set -e

echo "Starting daemon in background..."
cd /app/daemon
python main.py &
DAEMON_PID=$!

echo "Starting backend..."
exec /usr/local/bin/backend
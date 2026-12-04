#!/bin/bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js نصب نیست: https://nodejs.org"; exit 1; }
export ADMIN_PASSWORD=admin1234 PORT=3000
(sleep 2; (open http://localhost:3000 || xdg-open http://localhost:3000) >/dev/null 2>&1) &
node --no-warnings server/index.js

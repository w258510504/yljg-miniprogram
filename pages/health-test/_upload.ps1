$b64 = Get-Content 'D:\银龄管家小程序_新设计\pages\health-test\wxml_b64.txt' -Raw
$cmd = "echo '$b64' | base64 -d > /tmp/health-test.wxml.tmp ; cp /tmp/health-test.wxml.tmp /root/server/src/1-后端服务/public/store/pages/health-test/health-test.wxml ; echo OK"
$result = ssh -i 'C:\Users\pc\.ssh\id_ed25519_v3' -o ConnectTimeout=10 -o StrictHostKeyChecking=no root@182.254.182.108 $cmd
Write-Host $result

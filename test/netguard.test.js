const test = require('node:test');
const assert = require('node:assert');
const { isPrivateIp } = require('../lib/netguard');

test('özel/yerel adresler engellenir', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '100.64.0.1', '224.0.0.1'])
    assert.ok(isPrivateIp(ip), ip);
});
test('genel adresler serbest', () => {
  for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '172.15.0.1', '151.101.1.1', '2606:4700::1111'])
    assert.ok(!isPrivateIp(ip), ip);
});

'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const { generateInstallationKey, generateRequestProof } = require('../../lib/lamarzocco-client');

test('request proof is deterministic and 32-byte base64', () => {
    const secret = Buffer.from([...Array(32).keys()]);
    const proof1 = generateRequestProof('installation.nonce.123456', secret);
    const proof2 = generateRequestProof('installation.nonce.123456', secret);
    assert.equal(proof1, proof2);
    assert.equal(proof1, 'BlfqURadryEYezKjogtYu94Ry/uenIt3jDLlNih7KAU=');
    assert.equal(Buffer.from(proof1, 'base64').length, 32);
});

test('generated installation key contains a valid P-256 key pair', () => {
    const key = generateInstallationKey();
    const privateKey = crypto.createPrivateKey({
        key: Buffer.from(key.privateKeyB64, 'base64'),
        format: 'der',
        type: 'pkcs8',
    });
    const publicKey = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
    assert.equal(publicKey.toString('base64'), key.publicKeyB64);
    assert.equal(Buffer.from(key.secretB64, 'base64').length, 32);
});

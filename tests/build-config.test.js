'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const pkgPath = path.join(__dirname, '..', 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

test('build:mac script explicitly targets both arm64 and x64 dmg', () => {
  const script = pkg.scripts['build:mac'];
  assert.ok(script, 'scripts.build:mac must exist');
  assert.match(script, /--mac\s+dmg\b/);
  assert.match(script, /--arm64\b/);
  assert.match(script, /--x64\b/);
});

test('artifactName includes os and arch so arm64 and x64 DMGs do not collide', () => {
  assert.match(pkg.build.artifactName, /\$\{os\}/);
  assert.match(pkg.build.artifactName, /\$\{arch\}/);
  const macDmg = pkg.build.mac.target.find((t) => t.target === 'dmg');
  assert.ok(macDmg, 'build.mac.target must include dmg');
  assert.deepEqual(macDmg.arch, ['arm64', 'x64']);
});

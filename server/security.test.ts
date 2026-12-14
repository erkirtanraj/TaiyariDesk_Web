import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  verifySecretTimingSafe,
  hasPermission,
  sanitizeSlug,
  sanitizeUrl,
  sanitizeHexColor,
  validateEmail,
  validatePasswordStrength,
} from './security.ts';

test('scrypt password hashing verifies matching password and rejects wrong password', () => {
  const hash = hashPassword('Taiyari2026!');
  assert.ok(hash.startsWith('scrypt$'));
  assert.equal(verifyPassword('Taiyari2026!', hash), true);
  assert.equal(verifyPassword('WrongPass99', hash), false);
});

test('verifySecretTimingSafe compares secrets in constant time and rejects mismatches or empty values', () => {
  assert.equal(verifySecretTimingSafe('SuperSecret2026!', 'SuperSecret2026!'), true);
  assert.equal(verifySecretTimingSafe('SuperSecret2026?', 'SuperSecret2026!'), false);
  assert.equal(verifySecretTimingSafe('short', 'SuperSecret2026!'), false);
  assert.equal(verifySecretTimingSafe('', ''), false);
});

test('RBAC hasPermission enforces super_admin override and granular role permissions', () => {
  assert.equal(hasPermission(['super_admin'], [], 'settings.manage'), true);
  assert.equal(hasPermission(['content_manager'], ['dashboard.view', 'cms.manage'], 'cms.manage'), true);
  assert.equal(hasPermission(['student'], ['student.portal'], 'users.manage'), false);
  assert.equal(hasPermission(['content_manager'], ['cms.view'], ['users.manage', 'cms.view']), true);
});

test('sanitizeUrl blocks javascript: and data: schemes while permitting http/https/relative paths', () => {
  assert.equal(sanitizeUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeUrl('data:text/html,<script>alert(1)</script>'), '');
  assert.equal(sanitizeUrl('/exams/ssc-cgl'), '/exams/ssc-cgl');
  assert.equal(sanitizeUrl('https://taiyaridesk.in/about'), 'https://taiyaridesk.in/about');
});

test('validators and sanitizers normalize slugs, emails, hex colors, and password rules', () => {
  assert.equal(sanitizeSlug('SSC CGL Tier-I & II!'), 'ssc-cgl-tier-i-ii');
  assert.equal(validateEmail('aspirant@taiyaridesk.in'), true);
  assert.equal(validateEmail('not-an-email'), false);
  assert.equal(validatePasswordStrength('short1').valid, false);
  assert.equal(validatePasswordStrength('onlyletters').valid, false);
  assert.equal(validatePasswordStrength('Secure2027').valid, true);
  assert.equal(sanitizeHexColor('#1d4ed8', '#000000'), '#1d4ed8');
  assert.equal(sanitizeHexColor('red; background:url(x)', '#1d4ed8'), '#1d4ed8');
});

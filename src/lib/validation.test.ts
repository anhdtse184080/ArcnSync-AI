/// <reference types="node" />
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidPassword, isValidPhone, passwordError, phoneError } from './validation.ts';

test('isValidPhone: Vietnamese mobile only', () => {
  assert.equal(isValidPhone('0912345678'), true);
  assert.equal(isValidPhone('+84912345678'), true);
  assert.equal(isValidPhone(' 0381234567 '), true);
  assert.equal(isValidPhone('+12025550123'), false);
  assert.equal(isValidPhone('0212345678'), false);
  assert.equal(isValidPhone('091234567'), false);
  assert.equal(isValidPhone('09123456789'), false);
  assert.equal(isValidPhone('090-123-4567'), false);
});

test('isValidPassword: 8+ characters with a letter and a digit', () => {
  assert.equal(isValidPassword('abc12345'), true);
  assert.equal(isValidPassword('Mật khẩu1'), true);
  assert.equal(isValidPassword('abcdefgh'), false);
  assert.equal(isValidPassword('12345678'), false);
  assert.equal(isValidPassword('ab1'), false);
});

test('phoneError / passwordError: empty when valid, the English message otherwise', () => {
  assert.equal(phoneError('0912345678'), '');
  assert.equal(phoneError('+12025550123'), 'Enter a Vietnamese mobile number (10 digits, starting with 03/05/07/08/09).');
  assert.equal(passwordError('abc12345'), '');
  assert.equal(passwordError('abcdefgh'), 'Password must be at least 8 characters and contain both letters and numbers.');
});

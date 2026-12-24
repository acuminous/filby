import { registerCases } from '../src/node-test.js';
import { createStub } from './stub.js';

registerCases(createStub(), 'A stub that signs in with a password and reads only for a signed-in user');
registerCases(createStub({ readsWithoutUser: true }), 'A stub that reads without a signed-in user');
registerCases(createStub({ hints: false }), 'A stub that gives no hints');
registerCases(createStub({ signIn: 'device' }), 'A stub that signs in with a device code');
registerCases(createStub({ signIn: 'redirect' }), 'A stub that signs in with a redirect');

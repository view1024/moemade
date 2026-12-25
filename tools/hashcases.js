// 端末間の一致確認：Node側の要約値（tests/e2e/hash_check.py と、ゲームの ?hash=1 と同じ条件）
import { HASH_CASES, hashCase } from '../src/game/hashcheck.js';
console.log(JSON.stringify(HASH_CASES.map(hashCase)));

// 合言葉を入れる JS (NHData.siteOnly / tokenJs) の確かめの単体テスト。実行: node app/src/test/js/token-guard.test.mjs (Node 18 以上)
// 最上位のフレーム・https・対応サイトのホストのときだけ入れる。ページが文字列・配列のメソッドを差し替えても、すり抜けられないこと。
// GUARDED は NHData.siteOnly('window.__nhT="TOKEN";') の出力そのもの (Kotlin 側の NHDataTokenJsTest が同じ文字列と比べる。片方を変えたら両方直す)。
import vm from 'node:vm';
import assert from 'node:assert/strict';

const GUARDED = '(function(){var h=location.hostname,t=function(s){var n=h.length-s.length,i=0;if(n<1)return false;' +
  'for(;i<s.length;i++)if(h[n+i]!==s[i])return false;return true};' +
  'if(window.top===window&&location.protocol==="https:"&&(h==="syosetu.com"||t(".syosetu.com")||h==="syosetu.org"||t(".syosetu.org")||h==="kakuyomu.jp"||t(".kakuyomu.jp")))window.__nhT="TOKEN";})();\n';

// host・protocol のページで GUARDED を動かし、入った合言葉 (無ければ undefined) を返す。sub: iframe の中、patch: ページがメソッドを差し替えておく
function run(host, { protocol = 'https:', sub = false, patch = false } = {}) {
  const ctx = vm.createContext({ location: { hostname: host, protocol } });
  ctx.window = ctx;
  ctx.top = sub ? {} : ctx;
  if (patch) {
    vm.runInContext(
      'String.prototype.endsWith=function(){return true};String.prototype.includes=function(){return true};' +
      'String.prototype.indexOf=function(){return 0};Array.prototype.includes=function(){return true};' +
      'Array.prototype.indexOf=function(){return 0};RegExp.prototype.test=function(){return true};', ctx);
  }
  vm.runInContext(GUARDED, ctx);
  return ctx.__nhT;
}

for (const h of ['syosetu.com', 'ncode.syosetu.com', 'novel18.syosetu.com', 'syosetu.org', 'h.syosetu.org', 'kakuyomu.jp']) {
  assert.equal(run(h), 'TOKEN', h);
  assert.equal(run(h, { sub: true }), undefined, `iframe の ${h} には入れない`);
  assert.equal(run(h, { protocol: 'http:' }), undefined, `http の ${h} には入れない`);
}
for (const h of ['example.com', 'syosetu.com.example.com', 'evilsyosetu.com', 'kakuyomu.jp.evil', 'xkakuyomu.jp', '', 'yomikura.local']) {
  assert.equal(run(h), undefined, `${h} には入れない`);
  assert.equal(run(h, { patch: true }), undefined, `メソッドを差し替えても ${h} には入れない`);
}
assert.equal(run('ncode.syosetu.com', { patch: true }), 'TOKEN'); // 差し替えられていても、対応サイトでは今まで通り入る

console.log('token-guard: ok');

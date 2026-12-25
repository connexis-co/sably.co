import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkoutChannel } from '../src/lib/checkout-channel';
const target='https://hotm.io/demo?src=sably&offDiscount=031016&sck=cid~1.2%7Copp~xyz';
const meta='https://sably.co/co/curso/?utm_source=meta&utm_medium=paid_social&utm_content=ene27_a';
test('checkout preserves campaign, coupon, identifiers and referral source',()=>{
  const url = new URL(checkoutChannel(target,meta,'',true));
  assert.equal(url.searchParams.get('offDiscount'),'031016');
  assert.equal(url.searchParams.get('src'),'sably');
  assert.equal(url.searchParams.get('sck'),'cid~1.2|opp~xyz|ch~meta|ad~ene27_a');
  assert.equal(checkoutChannel(url.href,meta,'',true),url.href);
  assert.match(new URL(checkoutChannel(target,'https://sably.co/', 'https://chatgpt.com/',true)).searchParams.get('sck')!,/ch~chatgpt$/);
  assert.match(new URL(checkoutChannel(target,'https://sably.co/?utm_source=chatgpt_ads&utm_medium=cpc','https://chatgpt.com/',true)).searchParams.get('sck')!,/ch~oaads$/);
});
test('no extra tags without consent, without evidence, outside Hotmart or over length',()=>{
  assert.equal(checkoutChannel(target,meta,'',false),target);
  assert.equal(checkoutChannel(target,'https://sably.co/','',true),target);
  for(const link of [target+'x'.repeat(290),target.replace('hotm.io','external.invalid'),target.replace('sably','other')])
    assert.equal(checkoutChannel(link,meta,'',true),link);
});

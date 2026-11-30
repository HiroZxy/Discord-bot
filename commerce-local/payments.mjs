// PRÉRÉGLAGES INITIAUX (0.2), modifiables par boutique ; frais réels prioritaires.
export const DEFAULT_PAYMENT_RATES={CARTE:{percent:1.5,fixed:.25},PAYPAL:{percent:2.9,fixed:.35},KLARNA:{percent:4.99,fixed:.35}};
export const PAYMENT_LABELS={CARTE:'Carte',PAYPAL:'PayPal',KLARNA:'Klarna'};
const cents=n=>Math.round((n+Number.EPSILON)*100)/100;
export function classifyPayment(transaction={}){
 const d=transaction.paymentDetails||{},text=[transaction.gateway,transaction.formattedGateway,d.paymentMethodName,d.wallet,d.company].filter(Boolean).join(' ').toLowerCase();
 if(d.__typename==='PaypalWalletPaymentDetails'||/paypal/.test(text))return{method:'PAYPAL',recognized:true};
 if(/klarna/.test(text))return{method:'KLARNA',recognized:true};
 if(d.__typename==='CardPaymentDetails'||/visa|mastercard|cartes? bancaires?|\bcb\b|apple.?pay|google.?pay|credit.?card/.test(text))return{method:'CARTE',recognized:true};
 return{method:'CARTE',recognized:false};
}
export function paymentFee(order,shop={}){
 const details=order.payments||[];const classifications=details.map(p=>classifyPayment(p));const unique=[...new Set(classifications.map(p=>p.method))];
 const detected=order.paymentMethod?{method:order.paymentMethod,recognized:order.paymentRecognized!==false}:classifications.length?{method:unique.length===1?unique[0]:'CARTE',recognized:unique.length===1&&classifications.every(p=>p.recognized)}:{method:'CARTE',recognized:false};
 const rates=shop.paymentRates;if(!rates?.CARTE)throw Error('Grille de paiement à renseigner avant de calculer un résultat fiable.');const rate=rates[detected.method]||rates.CARTE;
 const real=Number.isFinite(order.realFees)&&order.realFees>=0;
 return{...detected,amount:real?cents(order.realFees):cents(Math.max(0,order.gross)*rate.percent/100+rate.fixed),status:real?'real':'estimated',source:real?(order.realFeeSource||'order_transactions'):'rate_grid',percent:rate.percent,fixed:rate.fixed};
}
export function paymentSummary(orders,shops){
 const groups=new Map(Object.keys(PAYMENT_LABELS).map(method=>[method,{method,count:0,gross:0,fees:0,real:0,estimated:0,unrecognized:0}]));
 for(const order of orders){const fee=paymentFee(order,shops.find(s=>s.id===order.shopId));const row=groups.get(fee.method);row.count++;row.gross+=order.gross;row.fees+=fee.amount;row[fee.status==='real'?'real':'estimated']++;if(!fee.recognized)row.unrecognized++;}
 return [...groups.values()].map(r=>({...r,gross:cents(r.gross),fees:cents(r.fees),effectiveRate:r.gross?r.fees/r.gross*100:null}));
}
// Settlement fees replace transaction fees only when the full charged amount is covered.
export function applyBalanceFees(orders,rows){
 const dedup=[...new Map(rows.filter(r=>r.id&&!r.test&&r.type==='CHARGE'&&r.amount?.currencyCode==='EUR'&&r.fee?.currencyCode==='EUR'&&Number.isFinite(Number(r.fee.amount))&&Number(r.fee.amount)>=0).map(r=>[r.id,r])).values()];
 const numeric=id=>String(id||'').split('/').at(-1);
 for(const order of orders){const ids=new Set((order.payments||[]).map(p=>numeric(p.id)));const matches=dedup.filter(r=>numeric(r.associatedOrder?.id)===numeric(order.id)||r.sourceOrderTransactionId&&ids.has(numeric(r.sourceOrderTransactionId)));const covered=matches.reduce((s,r)=>s+Number(r.amount.amount),0);if(matches.length&&Math.abs(covered-order.gross)<.011){order.realFees=cents(matches.reduce((s,r)=>s+Number(r.fee.amount),0));order.realFeeSource='balance_transactions';order.balanceFeeIds=matches.map(r=>r.id);}}
 return orders;
}


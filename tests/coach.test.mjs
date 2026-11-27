import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GET,POST,validateInput,validateOutput} from '../api/coach.js';

process.env.OPENAI_API_KEY='unit-test-only';process.env.COACH_ACCESS_CODE='unit-test-access';
const body={action:'review',question:'공부 습관을 어떻게 바꿀까?',answer:'작업을 반복하는 모습에서 꾸준한 연습을 읽었습니다. 오늘 오답 한 문제를 다시 풀겠습니다.',ask:'',step:4,spread:'one',focus:0,cards:[{id:'P08',orientation:'upright'}]};
const request=(value=body,origin='https://cardroom.example')=>new Request('https://cardroom.example/api/coach',{method:'POST',headers:{'content-type':'application/json','X-Coach-Code':'unit-test-access',origin},body:JSON.stringify(value)});
test('unauthenticated and cross-origin requests cannot spend API credit',async()=>{
  assert.equal(GET(new Request('https://cardroom.example/api/coach')).status,401);
  assert.equal((await POST(request(body,'https://another.example'))).status,403);
});
test('canonical card context rejects duplicate or fabricated cards and positions',()=>{
  assert.equal(validateInput(body).cards[0].position,'지금의 초점');
  assert.throws(()=>validateInput({...body,cards:[{id:'M99',orientation:'upright'}]}));
  assert.throws(()=>validateInput({...body,spread:'three',cards:Array(3).fill(body.cards[0])}));
  assert.throws(()=>validateInput({...body,focus:1}));
});
test('feedback requires five valid rubric checks and bounded content',()=>{
  const out={headline:'학습 피드백',strengths:[],improvements:[],checks:['present','present','partial','missing','present'],example:'학습 예시입니다.',followUp:'어떤 행동을 할까요?'};
  assert.ok(validateOutput(out));assert.equal(validateOutput({...out,checks:['present']}),false);
  assert.equal(validateOutput({...out,unexpected:'field'}),false);
});
test('valid API output is parsed; incomplete output is rejected without retries',async()=>{
  const original=globalThis.fetch;
  const out={headline:'그림의 반복 작업을 행동으로 연결했어요.',strengths:['관찰과 행동이 연결됩니다.'],improvements:['현재 상황도 확인해 보세요.'],checks:['present','present','partial','partial','present'],example:'반복 작업에서 연습이라는 주제를 읽었습니다. 오답 한 문제를 다시 풀어볼 수 있어요.',followUp:'오늘 반복할 문제는 무엇인가요?'};
  try{
    globalThis.fetch=async(url,opts)=>{assert.equal(url,'https://api.openai.com/v1/responses');const sent=JSON.parse(opts.body);assert.equal(sent.store,false);assert.equal(sent.text.format.strict,true);assert.equal(JSON.parse(sent.input[0].content).cards[0].id,'P08');return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(out)}]}]});};
    assert.equal((await POST(request())).status,200);
    globalThis.fetch=async()=>Response.json({status:'incomplete',output:[]});
    assert.equal((await POST(request())).status,502);
  }finally{globalThis.fetch=original;}
});

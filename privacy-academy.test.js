import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACADEMY_QUESTIONS, ACADEMY_CATEGORIES, ACADEMY_LEVELS, selectQuestions,
  createQuiz, currentQuestion, answerQuiz, nextQuiz, quizProgress, retryMistakes,
} from './privacy-academy.js';

test('15 structurally complete original questions: 3 categories, 3 difficulties, every RU/EN/UK field',()=>{
  assert.equal(ACADEMY_QUESTIONS.length,15);
  assert.equal(new Set(ACADEMY_QUESTIONS.map(q=>q.id)).size,15);
  const translations=field=>Array.isArray(field)&&field.length===3&&field.every(value=>typeof value==='string'&&value.trim().length>0);
  for(const q of ACADEMY_QUESTIONS){
    assert.ok(ACADEMY_CATEGORIES.includes(q.category));
    assert.ok(ACADEMY_LEVELS.includes(q.difficulty));
    assert.ok(translations(q.prompt)&&translations(q.explanation));
    assert.equal(q.options.length,3);assert.ok(q.options.every(translations));
    assert.ok(Number.isInteger(q.correct)&&q.correct>=0&&q.correct<q.options.length);
    for(let lang=0;lang<3;lang++)assert.equal(new Set(q.options.map(o=>o[lang])).size,3);
    const text=JSON.stringify(q);
    assert.doesNotMatch(text,/https?:\/\/|mailto:|<a\b|<form\b/i);
  }
  for(const category of ACADEMY_CATEGORIES){
    assert.equal(selectQuestions(category).length,5);
    for(const level of ACADEMY_LEVELS)assert.ok(selectQuestions(category,level).length>0);
  }
  const correctIndexes=new Set(ACADEMY_QUESTIONS.map(q=>q.correct));assert.equal(correctIndexes.size,3);
});
test('full quiz correct answers, immutable transitions and exact completion score',()=>{
  let state=createQuiz();
  assert.equal(state.ids.length,15);assert.equal(currentQuestion(state).id,state.ids[0]);
  assert.strictEqual(nextQuiz(state),state);
  for(let i=0;i<15;i++){
    const q=currentQuestion(state),previous=state;
    assert.equal(state.phase,'question');assert.equal(state.index,i);
    state=answerQuiz(state,q.correct);
    assert.notStrictEqual(state,previous);
    assert.equal(previous.answers.length,i);
    assert.equal(state.phase,'feedback');assert.equal(state.answers.length,i+1);
    assert.strictEqual(answerQuiz(state,q.correct),state); // no duplicate scoring
    state=nextQuiz(state);
  }
  assert.equal(state.phase,'complete');assert.equal(currentQuestion(state),null);
  assert.deepEqual(quizProgress(state),{correct:15,total:15,answered:15,percent:100});
  assert.strictEqual(nextQuiz(state),state);assert.strictEqual(answerQuiz(state,0),state);
});
test('category and difficulty filters, invalid filters and options do not invent questions',()=>{
  const state=createQuiz({category:'passwords',difficulty:'basic'});
  assert.equal(state.ids.length,2);
  assert.ok(state.ids.every(id=>ACADEMY_QUESTIONS.find(q=>q.id===id).category==='passwords'));
  for(const option of [-1,3,1.5,'1',NaN,null])assert.strictEqual(answerQuiz(state,option),state);
  const invalid=createQuiz({category:'bad'});
  assert.equal(invalid.phase,'complete');assert.deepEqual(quizProgress(invalid),{correct:0,total:0,answered:0,percent:0});
  assert.deepEqual(createQuiz({category:'access',ids:['pass-unique','access-passkey','access-passkey','not-here']}).ids,['access-passkey']);
});
test('wrong answers remain reviewable; retry only mistakes uses fresh score and same ordered IDs',()=>{
  let state=createQuiz({category:'scams'});
  const wrongIds=[];
  while(state.phase!=='complete'){
    const q=currentQuestion(state),wrong=state.index===1||state.index===4;
    if(wrong)wrongIds.push(q.id);
    state=nextQuiz(answerQuiz(state,wrong?(q.correct+1)%3:q.correct));
  }
  assert.deepEqual(quizProgress(state),{correct:3,total:5,answered:5,percent:60});
  assert.deepEqual(state.answers.filter(a=>!a.correct).map(a=>a.id),wrongIds);
  let retry=retryMistakes(state);assert.deepEqual(retry.ids,wrongIds);assert.equal(retry.answers.length,0);
  while(retry.phase!=='complete')retry=nextQuiz(answerQuiz(retry,currentQuestion(retry).correct));
  assert.deepEqual(quizProgress(retry),{correct:2,total:2,answered:2,percent:100});
  assert.equal(state.answers.length,5);assert.equal(retryMistakes(retry).phase,'complete');
});

const byId = id => document.getElementById(id);
const keys = {
  books:'reading4:books',
  progress:'reading4:progress',
  resume:'reading4:resume'
};
const skillNames = ['어휘','문장 이해','문맥'];
const sets = new Map(readingIndex.map(set => [set.id,set]));
const passages = readingIndex.flatMap(set => set.items.map(([number]) => set.id + '/' + number));
const passageLabels = new Map(passages.map((key,index) => [key,'지문 ' + (index + 1)]));
const loadedSets = new Map();
window.readingSets = {};
let books = read(keys.books,[{name:'기본 단어장',words:[]}]);
let progress = read(keys.progress,{});
let selectedBook = 0;
let selectedWord;
let lastWordButton;
let noticeTimer;
let loadVersion = 0;
let playbackRequest = 0;
let activeKey = '';
let activeUntil = 0;
let lastTick = performance.now();
let level = 'beginner';

function read(key,fallback) {
  try { return JSON.parse(localStorage.getItem(key)) || fallback; }
  catch { return fallback; }
}

function store(key,value) {
  try {
    localStorage.setItem(key,JSON.stringify(value));
    return true;
  } catch {
    notify('이 브라우저에 학습 기록을 저장하지 못했어요.');
    return false;
  }
}

function notify(message) {
  byId('status').textContent = message;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { byId('status').textContent = ''; },3500);
}

function element(tag,className,text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function replace(node,...children) {
  node.textContent = '';
  node.append(...children);
}

function options(id,values,pick) {
  const select = byId(id);
  const previous = String(pick === undefined ? select.value : pick);
  replace(select,...values.map(([name,value]) => new Option(name,value)));
  if (values.some(([,value]) => String(value) === previous)) select.value = previous;
}

function loadSet(id) {
  if (!loadedSets.has(id)) {
    const pending = new Promise((resolve,reject) => {
      const script = element('script');
      script.src = 'data/' + id + '.js?v=1';
      script.onload = () => {
        script.remove();
        if (window.readingSets[id]) resolve(window.readingSets[id]);
        else reject(new Error('Missing data'));
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('Failed to load reading'));
      };
      document.head.append(script);
    }).catch(error => {
      loadedSets.delete(id);
      throw error;
    });
    loadedSets.set(id,pending);
  }
  return loadedSets.get(id);
}

function bookmark() {
  const mark = read(keys.resume,null);
  const button = byId('resume');
  button.hidden = !mark || !passageLabels.has(mark.group + '/' + mark.number);
}

async function openPassage(remember = true) {
  captureTime();
  activeKey = '';
  activeUntil = 0;
  closeWord();
  stopAudio();
  const version = ++loadVersion;
  const [group,selectedNumber] = byId('passage').value.split('/');
  const number = Number(selectedNumber);
  const message = byId('loading');
  byId('reading').hidden = true;
  byId('retry').hidden = true;
  message.hidden = false;
  message.textContent = '지문을 불러오는 중이에요.';
  try {
    const readings = await loadSet(group);
    if (version !== loadVersion) return;
    const passage = readings.find(item => item.number === number);
    if (!passage) throw new Error('Missing passage');
    const key = group + '/' + number;
    if (remember) {
      store(keys.resume,{group,number});
      bookmark();
    }
    renderPassage(passage,key);
    activeKey = key;
    message.hidden = true;
    byId('reading').hidden = false;
  } catch {
    if (version !== loadVersion) return;
    message.textContent = '지문을 불러오지 못했어요.';
    byId('retry').hidden = false;
  }
}

function showLevel(next) {
  captureTime();
  activeUntil = 0;
  level = next;
  const isBeginner = next === 'beginner';
  byId('beginner').hidden = !isBeginner;
  byId('levelStatus').hidden = isBeginner;
  byId('levelStatus').textContent = (next === 'intermediate' ? '중급' : '고급') + ' 자료를 준비 중이에요.';
  Array.prototype.forEach.call(byId('levels').querySelectorAll('button'),button => {
    button.setAttribute('aria-pressed',String(button.dataset.level === next));
  });
  if (!isBeginner) stopAudio();
}

function showSection(section) {
  captureTime();
  activeUntil = 0;
  stopAudio();
  for (const [panel,tab] of [['study','studyTab'],['books','bookTab'],['report','reportTab']]) {
    byId(panel).hidden = panel !== section;
    byId(tab).setAttribute('aria-pressed',String(panel === section));
  }
  if (section === 'books') renderBooks();
  if (section === 'report') renderDashboard();
  window.scrollTo(0,0);
}

const player = byId('audioPlayer');

function stopAudio() {
  playbackRequest++;
  player.pause();
  player.hidden = true;
}

function speak(id) {
  stopAudio();
  const request = playbackRequest;
  const offerPlayer = () => {
    if (request !== playbackRequest) return;
    player.hidden = false;
    notify('영어 음성이 시작되지 않았어요. 플레이어에서 재생을 눌러 주세요.');
  };
  player.onerror = () => {
    if (player.error) offerPlayer();
  };
  player.src = 'audio/' + Math.floor((id - 1) / 512) + '/' + id + '.mp3';
  const playback = player.play();
  if (playback) playback.catch(error => {
    if (error.name !== 'AbortError') offerPlayer();
  });
}

function closeWord() {
  selectedWord = undefined;
  byId('selection').hidden = true;
}

function wordButton(word) {
  const [english,korean,audio] = word;
  const button = element('button','word');
  button.type = 'button';
  const spelling = element('strong','',english);
  spelling.lang = 'en';
  button.append(spelling,element('span','meaning',korean));
  button.onclick = () => {
    speak(audio);
    selectedWord = word;
    lastWordButton = button;
    byId('selected').textContent = english + ' · ' + korean;
    byId('selection').hidden = false;
  };
  return button;
}

function record(key) {
  return progress[key] || {done:[],seconds:0,attempts:[],written:{}};
}

function updateRecord(key,entry) {
  progress[key] = entry;
  store(keys.progress,progress);
}

function markButton(key,index,count) {
  const button = element('button','mark');
  button.type = 'button';
  button.setAttribute('aria-label',(index + 1) + '번 문장 해석 완료 표시');
  const update = () => {
    const done = record(key).done.includes(index);
    button.textContent = done ? '✓ 해석 완료' : '해석 완료 표시';
    button.setAttribute('aria-pressed',String(done));
    byId('count').textContent = record(key).done.length + ' / ' + count + '문장 해석 완료';
  };
  button.onclick = () => {
    const entry = record(key);
    entry.done = entry.done.includes(index) ? entry.done.filter(value => value !== index) : entry.done.concat(index);
    updateRecord(key,entry);
    update();
  };
  update();
  return button;
}

function details(title,...contents) {
  const box = element('details','reading-notes');
  box.append(element('summary','',title),...contents);
  return box;
}

function chunks(sentence) {
  const words = sentence.match(/\S+/g) || [];
  if (words.length < 5) return sentence;
  const terms = words.map(word => word.toLowerCase().replace(/^[("'“‘]+|[.,!?;:)"'”’]+$/g,''));
  const determiners = /^(?:a|an|the|this|that|these|those|my|your|his|her|its|our|their|some|any|each|every|another|both|no|such|many|much|few|several)$/;
  const pronouns = /^(?:i|you|he|she|it|we|they|someone|anyone|everyone|something|anything|nothing)$/;
  const auxiliaries = /^(?:am|is|are|was|were|be|been|being|can|could|may|might|must|shall|should|will|would|do|does|did|have|has|had)(?:n't)?$/;
  const prepositions = /^(?:about|above|across|after|against|along|among|around|as|at|before|behind|below|between|by|despite|during|for|from|in|inside|into|of|off|on|onto|out|over|past|since|through|throughout|to|toward|under|until|up|upon|with|within|without)$/;
  const linkers = /^(?:and|or|but|yet|so|than|when|whenever|where|whether|while|who|whose|which|what|why|how|if|unless|although|because|once)$/;
  const verbs = /^(?:accept|add|affect|allow|appear|ask|avoid|becom|begin|believ|belong|bring|build|call|care|chang|choos|com|compar|consider|continu|creat|decid|describ|develop|disappear|discover|do|draw|encourag|end|expect|explain|fac|feel|felt|find|follow|forg|form|get|giv|go|grow|happen|hear|help|hold|includ|increas|influenc|involv|join|keep|know|learn|leav|let|lik|liv|look|los|mak|mean|meet|mov|need|notic|offer|open|pay|play|point|prefer|preserv|prevent|provid|put|reach|read|receiv|reduc|relat|remain|remember|replac|requir|rais|respond|return|run|say|seem|see|send|serv|show|sit|sound|speak|spend|stand|start|stay|stop|studi|study|suggest|support|tak|talk|teach|tell|thank|think|told|took|treat|tri|try|turn|understand|us|valu|view|visit|wait|want|watch|went|work|writ)(?:e|es|s|ed|d|ing|t|en|n|ne)?$/;
  const fixed = /\b(?:a lot of|a number of|at (?:all|first|last|least|once|the same time)|as (?:a result|long as|soon as|well as)|because of|both sides|by the way|each other|even (?:if|when|though)|for (?:example|instance)|in (?:addition to|front of|order to|spite of|fact)|instead of|kind of|more than|no longer|one another|out of|rather than|such as|used to|have to|has to|had to|going to|able to|according to|due to|look(?:s|ed|ing)? (?:at|for|after|up)|take(?:s|n)? (?:care of|part in|place)|pay(?:s|ing)? attention to)\b/g;
  const joined = terms.join(' ');
  const protectedBreaks = new Set();
  for (const match of joined.matchAll(fixed)) {
    const start = joined.slice(0,match.index).split(' ').length - 1;
    const size = match[0].split(' ').length;
    for (let index = start + 1; index < start + size; index++) protectedBreaks.add(index);
  }

  function boundary(index) {
    if (index === words.length) return 0;
    const before = terms[index - 1];
    const after = terms[index];
    if (/[,:;]["”’)]*$/.test(words[index - 1])) return 8;
    if (protectedBreaks.has(index)) return -24;
    if (auxiliaries.test(before) || /^(?:not|never|very|quite|really|only|too|just|almost|especially|still|no)$/.test(before)) return -13;
    if (prepositions.test(before) || linkers.test(before)) return -13;
    if (determiners.test(before) && !(before === 'that' && (pronouns.test(after) || determiners.test(after)))) return -15;
    if (before === 'also' && verbs.test(after)) return -7;
    if (/^[—–-]$/.test(words[index]) || /^[—–-]$/.test(words[index - 1])) return -12;
    if (after === 'even' && /^(?:if|when|though)$/.test(terms[index + 1])) return 9;
    if (after === 'that' && (determiners.test(terms[index + 1]) || pronouns.test(terms[index + 1]) || /ing$/.test(terms[index + 1] || ''))) return 7;
    if (linkers.test(after)) return 7;
    if (prepositions.test(after)) {
      if (after === 'of') return -8;
      if (after === 'to' && (auxiliaries.test(before) || /^(?:want|wants|wanted|need|needs|needed|try|tries|tried|seem|seems|seemed|begin|begins|began|start|starts|started)$/.test(before))) return -9;
      return 6;
    }
    if (after === 'still' && (auxiliaries.test(terms[index + 1]) || verbs.test(terms[index + 1]))) return 5;
    if (auxiliaries.test(after)) return 5;
    if (verbs.test(after)) return 4;
    if (determiners.test(after) && /ing$/.test(before)) return -5;
    if (determiners.test(after) || pronouns.test(after)) return 2;
    if (/^[A-Z]/.test(words[index]) && /^[A-Z]/.test(words[index - 1])) return -8;
    if (/-$/.test(words[index - 1]) || /^(?:own|same|other|new|old|different|small|large|long|short|young|good|bad|first|last|next|real|main|whole)$/.test(before)) return -7;
    return -4;
  }

  const scores = Array(words.length + 1).fill(-Infinity);
  const previous = Array(words.length + 1).fill(0);
  scores[0] = 0;
  for (let end = 1; end <= words.length; end++) {
    const breakScore = boundary(end);
    for (let start = Math.max(0,end - 11); start < end; start++) {
      const length = end - start;
      if (words.slice(start,end - 1).some((word,offset) =>
        /[;:]$/.test(word) || (/,["”’)]*$/.test(word) && pronouns.test(terms[start + offset + 1])))) continue;
      const lengthScore = [0,-12,-1,2,2,0,-3,-7,-12,-18,-25,-33][length];
      const score = scores[start] + lengthScore + breakScore - (start ? 2 : 0);
      if (score > scores[end]) {
        scores[end] = score;
        previous[end] = start;
      }
    }
  }

  const phrases = [];
  for (let end = words.length; end > 0; end = previous[end]) {
    phrases.unshift(words.slice(previous[end],end).join(' '));
  }
  return phrases.join(' / ');
}

function grammarPoint(sentence) {
  if (/^(?:if|unless)\b/i.test(sentence)) return '문장 앞의 조건절에서 어떤 조건이 충족될 때 뒤의 일이 일어나는지 확인하세요.';
  if (/^(?:when|once)\b/i.test(sentence)) return '문장 앞의 시간절을 먼저 읽고, 그때 어떤 일이 일어나는지 뒷부분에서 확인하세요.';
  if (/\b(?:although|even though)\b/i.test(sentence)) return 'although나 even though가 이끄는 양보절과 글쓴이가 전달하려는 주절을 구별해 읽으세요.';
  if (/\b(?:because)\s+\w/i.test(sentence) && !/\bbecause of\b/i.test(sentence)) return 'because 뒤가 앞에 나온 행동이나 결과의 이유를 설명하는지 확인하세요.';
  return '';
}

function renderPassage(passage,key) {
  byId('readingTitle').textContent = passageLabels.get(key);
  byId('fullText').textContent = passage.sentences.map(row => row[0]).join(' ');
  const sentenceWords = passage.sentences.map(() => []);
  passage.words.forEach(word => {
    const english = word[0].toLowerCase().replace(/[.*+?^\u0024{}()|[\]\\]/g,'\\$&');
    const pattern = new RegExp('(?:^|[^A-Za-z])' + english + '(?:$|[^A-Za-z])','i');
    const index = passage.sentences.findIndex(([sentence]) => pattern.test(sentence));
    if (index >= 0) sentenceWords[index].push(word);
  });
  replace(byId('passageWords'),...passage.words.map(wordButton));
  replace(byId('sentences'),...passage.sentences.map(([english,korean,audio],index) => {
    const card = element('article','card');
    const row = element('div','reading');
    const listen = element('button','number',String(index + 1).padStart(2,'0'));
    listen.type = 'button';
    listen.setAttribute('aria-label',(index + 1) + '번 문장 듣기');
    listen.onclick = () => speak(audio);
    const line = element('p','sentence',english);
    line.lang = 'en';
    row.append(listen,line);
    card.append(row);
    if (sentenceWords[index].length) {
      const vocab = element('div','words');
      vocab.append(...sentenceWords[index].map(wordButton));
      card.append(vocab);
    }
    const split = element('p','chunk',chunks(english));
    split.lang = 'en';
    const grammar = grammarPoint(english);
    const interpretation = details('해석 보기',element('p','',korean));
    if (grammar) interpretation.append(element('p','hint',grammar));
    card.append(markButton(key,index,passage.sentences.length),details('끊어읽기 보기',split),interpretation);
    return card;
  }));
  renderQuiz(passage,key);
  renderWritten(passage,key);
}

function questionsFor(passage) {
  const [term,meaning] = passage.words[0];
  const meanings = [...new Set(passage.words.map(row => row[1]))].filter(text => text !== meaning);
  const translations = [...new Set(passage.sentences.map(row => row[1]))];
  const sentence = passage.sentences[1];
  const alternatives = translations.filter(text => text !== sentence[1]);
  const cloze = passage.sentences.find(row => row[0].split(' ').some(word => /^\w{6,}$/.test(word))) || passage.sentences[0];
  const target = cloze[0].split(' ').find(word => /^\w{6,}$/.test(word)) || cloze[0].split(' ')[0];
  const choices = [...new Set(passage.words.map(row => row[0]))].filter(word => word.toLowerCase() !== target.toLowerCase()).reverse();
  return [
    [term + '의 뜻은?',meaning,...meanings.slice(0,2)],
    ['다음 문장의 뜻으로 알맞은 것은? ' + sentence[0],sentence[1],...alternatives.slice(0,2)],
    ['해석을 보고 빈칸을 채우세요. ' + cloze[1] + ' · ' + cloze[0].replace(target,'_____'),target,...choices.slice(0,2)]
  ];
}

function renderQuiz(passage,key) {
  const form = byId('quiz');
  const questions = questionsFor(passage);
  const prompts = questions.map(([question,...choices],index) => {
    const field = element('fieldset','question');
    field.append(element('legend','',skillNames[index] + ' · ' + question));
    choices.forEach((_,offset) => {
      const order = (offset + passage.number + index) % choices.length;
      const label = element('label','choice');
      const input = element('input');
      input.type = 'radio';
      input.name = 'answer-' + index;
      input.value = order;
      input.required = true;
      label.append(input,element('span','',choices[order]));
      field.append(label);
    });
    return field;
  });
  const submit = element('button','primary','채점하기');
  const result = element('div','result');
  result.setAttribute('aria-live','polite');
  replace(form,...prompts,submit,result);
  form.onsubmit = event => {
    event.preventDefault();
    const answers = new FormData(form);
    if (questions.some((_,number) => !answers.has('answer-' + number))) return;
    const correct = questions.map((_,number) => answers.get('answer-' + number) === '0');
    const entry = record(key);
    const attempt = {correct,at:new Date().toISOString()};
    entry.attempts.push(attempt);
    updateRecord(key,entry);
    const retry = element('button','','다시 풀기');
    retry.type = 'button';
    retry.onclick = () => {
      renderQuiz(passage,key);
      form.querySelector('input').focus();
    };
    replace(result,element('strong','',formatScore(attempt)),...questions.map((question,index) =>
      element('p','',skillNames[index] + ' · ' + (correct[index] ? '정답' : '오답 · 정답은 ' + question[1]))),retry);
    prompts.forEach(field => { field.disabled = true; });
    submit.disabled = true;
  };
}

function renderWritten(passage,key) {
  const first = passage.sentences[0];
  const middle = passage.sentences[Math.floor(passage.sentences.length / 2)];
  const last = passage.sentences[passage.sentences.length - 1];
  const entries = [
    ['다음 문장을 우리말로 옮기세요. ' + first[0],first[1],'영어 문장의 주어와 동작을 빠뜨리지 않았는지 확인하세요.'],
    ['다음 뜻을 영어 한 문장으로 쓰세요. ' + middle[1],middle[0],'주어와 동사의 어순, 시제, 문장 끝 문장부호를 확인하세요.'],
    ['지문에서 중요한 문장을 하나 골라 우리말로 쓰고, 왜 골랐는지 설명하세요.',last[1],
      '예시 외에 다른 문장도 가능해요. 지문 내용에 맞게 해석하고 고른 이유를 썼는지 확인하세요.']
  ];
  replace(byId('written'),element('h2','','주관식 3문제'),...entries.map(([prompt,answer,check],index) => {
    const wrapper = element('div','question written-question');
    const id = 'written-answer-' + index;
    const label = element('label','',(index + 1) + '. ' + prompt);
    label.htmlFor = id;
    const input = element('textarea');
    input.id = id;
    input.rows = 2;
    input.lang = index === 1 ? 'en' : 'ko';
    const entry = record(key);
    input.value = (entry.written && entry.written[index]) || '';
    input.onchange = () => {
      const current = record(key);
      if (!current.written) current.written = {};
      if (input.value.trim()) current.written[index] = input.value.trim();
      else delete current.written[index];
      updateRecord(key,current);
    };
    wrapper.append(label,input,details('예시 답안과 확인 기준',element('p','',answer),element('p','hint',check)));
    return wrapper;
  }));
}

function renderBooks() {
  options('book',books.map(({name},i) => [name,i]),selectedBook);
  options('destination',books.map(({name},i) => [name,i]));
  const rows = books[selectedBook].words.map(([english,korean,audio],index) => {
    const row = element('div','saved-row');
    const listen = element('button','word',english);
    listen.type = 'button';
    listen.lang = 'en';
    listen.onclick = () => {
      speak(audio);
      const englishVisible = listen.lang === 'en';
      listen.textContent = englishVisible ? korean : english;
      listen.lang = englishVisible ? 'ko' : 'en';
    };
    const remove = element('button','','삭제');
    remove.type = 'button';
    remove.setAttribute('aria-label',english + ' 삭제');
    remove.onclick = () => {
      books[selectedBook].words.splice(index,1);
      if (store(keys.books,books)) notify('단어장에서 삭제했어요.');
      renderBooks();
    };
    row.append(listen,remove);
    return row;
  });
  replace(byId('saved'),...(rows.length ? rows : [element('p','hint','아직 저장한 단어가 없어요.')]));
}

function formatScore(attempt) {
  if (!attempt) return '—';
  const count = attempt.correct.filter(Boolean).length;
  return Math.round(100 * count / 3) + '점 (' + count + '/3)';
}

function formatTime(seconds) {
  return Math.floor(seconds / 60) + '분 ' + Math.floor(seconds % 60) + '초';
}

function renderDashboard() {
  const records = [];
  const latest = [];
  let finished = 0;
  let seconds = 0;
  let total = 0;
  readingIndex.forEach(group => group.items.forEach(([number,count]) => {
    const entry = record(group.id + '/' + number);
    const current = entry.attempts[entry.attempts.length - 1];
    total += count;
    finished += entry.done.length;
    seconds += entry.seconds;
    if (current) latest.push(current);
    if (entry.done.length || entry.seconds || current) {
      const row = element('tr');
      row.append(element('th','',passageLabels.get(group.id + '/' + number)),
        ...[entry.done.length + '/' + count,formatTime(entry.seconds),formatScore(entry.attempts[0]),formatScore(current),
          String(entry.attempts.length)].map(value => element('td','',value)));
      records.push(row);
    }
  }));
  const metrics = [['문장 진도',finished + ' / ' + total],['활동 시간',formatTime(seconds)],['응시 지문',latest.length + ' / 731']];
  replace(byId('metrics'),...metrics.map(([label,value]) => {
    const box = element('div','metric');
    box.append(element('span','hint',label),element('strong','',value));
    return box;
  }));
  replace(byId('skills'),...skillNames.map((name,index) => {
    const correct = latest.filter(attempt => attempt.correct[index]).length;
    return element('li','',name + ' · ' + (latest.length ? Math.round(100 * correct / latest.length) + '%' : '응시 기록 없음'));
  }));
  const noRecord = element('tr');
  const note = element('td','','아직 학습 기록이 없어요.');
  note.colSpan = 6;
  noRecord.append(note);
  replace(byId('reportRows'),...(records.length ? records : [noRecord]));
}

function captureTime() {
  const now = performance.now();
  if (activeKey && level === 'beginner' && !byId('study').hidden && !document.hidden && activeUntil > lastTick) {
    const seconds = Math.max(0,Math.min(now,activeUntil) - lastTick) / 1000;
    if (seconds) {
      const entry = record(activeKey);
      entry.seconds += seconds;
      updateRecord(activeKey,entry);
    }
  }
  lastTick = now;
}

function touchActivity(event) {
  if (event && event.target && !byId('reading').contains(event.target)) return;
  captureTime();
  if (activeKey && level === 'beginner' && !byId('study').hidden && !document.hidden) {
    activeUntil = lastTick + 60000;
    const saved = read(keys.resume,null);
    if (!saved) {
      const [group,number] = activeKey.split('/');
      store(keys.resume,{group,number:Number(number)});
      bookmark();
    }
  }
}

byId('passage').onchange = () => openPassage();
byId('retry').onclick = () => openPassage();
byId('resume').onclick = () => {
  const mark = read(keys.resume,null);
  const group = mark && sets.get(mark.group);
  if (!group) return;
  const key = group.id + '/' + mark.number;
  if (!passageLabels.has(key)) return;
  byId('passage').value = key;
  openPassage();
};
byId('levels').onclick = event => {
  const button = event.target.closest('button');
  if (button) showLevel(button.dataset.level);
};
byId('studyTab').onclick = () => showSection('study');
byId('bookTab').onclick = () => showSection('books');
byId('reportTab').onclick = () => showSection('report');
byId('book').onchange = () => { selectedBook = Number(byId('book').value); renderBooks(); };
byId('close').onclick = () => {
  closeWord();
  if (lastWordButton) lastWordButton.focus();
};
byId('save').onclick = () => {
  if (!selectedWord) return;
  const book = books[Number(byId('destination').value)];
  if (book.words.some(word => word[0] === selectedWord[0] && word[1] === selectedWord[1])) {
    notify('이미 단어장에 있는 단어예요.');
    return;
  }
  book.words.push(selectedWord);
  if (store(keys.books,books)) notify('단어장에 추가했어요.');
  closeWord();
};
byId('create').onsubmit = event => {
  event.preventDefault();
  const name = byId('name').value.trim();
  if (!name) return;
  if (books.some(book => book.name === name)) {
    notify('이미 같은 이름의 단어장이 있어요.');
    return;
  }
  books.push({name,words:[]});
  selectedBook = books.length - 1;
  if (store(keys.books,books)) notify('새 단어장을 만들었어요.');
  byId('name').value = '';
  renderBooks();
};
document.addEventListener('click',touchActivity,true);
document.addEventListener('keydown',touchActivity,true);
document.addEventListener('visibilitychange',() => { lastTick = performance.now(); activeUntil = 0; });
window.addEventListener('pagehide',captureTime);
window.addEventListener('scroll',() => touchActivity(),{passive:true});
setInterval(captureTime,5000);
for (const id of ['grade','year','exam']) byId(id).closest('div').remove();
if (new URLSearchParams(location.search).has('embedded')) {
  byId('study').querySelector('h1').hidden = true;
  byId('levels').style.display = 'none';
}
options('passage',passages.map(key => [passageLabels.get(key),key]));
renderBooks();
bookmark();
openPassage(false);

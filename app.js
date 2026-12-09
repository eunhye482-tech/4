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
  if (!isBeginner) {
    closeWord();
    stopAudio();
  }
}

function showSection(section) {
  captureTime();
  activeUntil = 0;
  stopAudio();
  closeWord();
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
  if ('speechSynthesis' in window && window.speechSynthesis.speaking) window.speechSynthesis.cancel();
  player.hidden = true;
}

function speak(id,text = '') {
  stopAudio();
  if (!id && text) {
    if ('speechSynthesis' in window && 'SpeechSynthesisUtterance' in window) {
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = 0.9;
      window.speechSynthesis.speak(utterance);
    } else {
      notify('이 브라우저에서 영어 음성을 재생할 수 없어요.');
    }
    return;
  }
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

const customMeaning = element('input');
customMeaning.id = 'customMeaning';
customMeaning.type = 'text';
customMeaning.maxLength = 100;
customMeaning.placeholder = '뜻 직접 입력';
customMeaning.setAttribute('aria-label','뜻 직접 입력');
customMeaning.hidden = true;
byId('selected').after(customMeaning);
customMeaning.oninput = () => { byId('save').disabled = !customMeaning.value.trim(); };

function closeWord(restoreFocus = false) {
  selectedWord = undefined;
  const selection = byId('selection');
  selection.hidden = true;
  byId('beginner').append(selection);
  if (lastWordButton) {
    lastWordButton.setAttribute('aria-expanded','false');
    if (restoreFocus) lastWordButton.focus({preventScroll:true});
    lastWordButton = undefined;
  }
}

function wordButton(word) {
  const [english,korean,audio] = word;
  const button = element('button','text-word',english);
  button.type = 'button';
  button.lang = 'en';
  button.setAttribute('aria-expanded','false');
  button.setAttribute('aria-controls','selection');
  button.onclick = () => {
    closeWord();
    selectedWord = word;
    lastWordButton = button;
    button.setAttribute('aria-expanded','true');
    byId('selected').textContent = english + ' · ' + (korean || '등록된 뜻이 없어요.');
    customMeaning.value = '';
    customMeaning.hidden = Boolean(korean);
    const save = byId('save');
    save.disabled = !korean;
    const selection = byId('selection');
    const anchor = button.closest('.reading, .chunk, .full-sentence');
    anchor.after(selection);
    selection.hidden = false;
    selection.scrollIntoView({block:'nearest'});
    (korean ? save : byId('close')).focus({preventScroll:true});
    speak(audio,english);
  };
  return button;
}

const sharedReadingVocabulary = new Map(window.readingVocabulary || []);
const fixedExpressions = [
  [/^(?:(?:am|is|are|was|were|be|been|being|'m|'s|'re) about to|(?:i'm|he's|she's|it's|we're|you're|they're) about to)$/,'막 ~하려고 하다'],
  [/^look(?:s|ed|ing)? forward to$/,'~을 기대하다'],
  [/^(?:take|takes|took|taken|taking) care of$/,'~을 돌보다, 처리하다'],
  [/^(?:have|has|had) to$/,'~해야 하다'],
  [/^(?:be|am|is|are|was|were|been) able to$/,'~할 수 있다'],
  [/^(?:be|am|is|are|was|were|been) going to$/,'~할 예정이다'],
  [/^used to$/,'예전에는 ~하곤 했다'],
  [/^(?:be|am|is|are|was|were|been) supposed to$/,'~하기로 되어 있다'],
  [/^(?:be|am|is|are|was|were|been) made up of$/,'~로 이루어져 있다'],
  [/^because of$/,'~ 때문에'],
  [/^in order to$/,'~하기 위해'],
  [/^as soon as$/,'~하자마자'],
  [/^as well as$/,'~뿐만 아니라'],
  [/^even though$/,'비록 ~이지만'],
  [/^such as$/,'~와 같은'],
  [/^instead of$/,'~ 대신에'],
  [/^in front of$/,'~의 앞에'],
  [/^according to$/,'~에 따르면'],
  [/^for example$/,'예를 들어'],
  [/^at least$/,'적어도'],
  [/^each other$/,'서로'],
  [/^a lot of$/,'많은'],
  [/^a number of$/,'여러, 다수의'],
  [/^no longer$/,'더 이상 ~하지 않는'],
  [/^(?:look|looks|looked|looking) after$/,'~을 돌보다'],
  [/^(?:find|finds|found|finding) out$/,'알아내다'],
  [/^(?:give|gives|gave|given|giving) up$/,'포기하다'],
];
const basicMeanings = new Map(Object.entries({
  ...{"one":"하나, 한 사람","also":"또한","some":"몇몇, 약간의","someone":"누군가","even":"심지어, ~조차","thing":"것, 물건","things":"것들, 물건들","while":"~하는 동안, 반면에","much":"많은, 훨씬","like":"좋아하다, ~처럼","two":"둘, 두 개","very":"매우","there":"거기에, ~이 있다","each":"각각의","both":"둘 다","become":"~이 되다","after":"~후에","only":"오직, ~만","easier":"더 쉬운","says":"말하다","next":"다음의, 그다음에","get":"얻다, 받다, ~하게 되다","made":"만들었다, 만들어진","over":"~위로, ~넘게, ~동안","once":"한 번, 일단 ~하면, 예전에","well":"잘","through":"~을 통과하여, ~을 통해","cannot":"~할 수 없다","away":"떨어져, 멀리","too":"너무, ~도","all":"모두, 모든","between":"~사이에","author":"글쓴이, 저자","say":"말하다","again":"다시","now":"지금","several":"몇몇의, 여러","no":"아니요, ~이 없는","go":"가다","harder":"더 어려운, 더 열심히","few":"거의 없는, 소수의","always":"항상","quite":"꽤, 상당히","come":"오다","yet":"아직, 하지만","put":"놓다, 두다","doing":"하는 중, 하는 것","back":"뒤로, 다시","never":"결코 ~하지 않다","sometimes":"때때로","just":"그냥, 딱, 방금","else":"그 밖에, 다른","comes":"오다","far":"멀리, 훨씬","most":"대부분의, 가장","still":"여전히, 그래도","neither":"둘 다 ~아니다","another":"또 다른","other":"다른","before":"~전에","last":"마지막의, 지속되다","same":"같은","any":"어떤, 아무","enough":"충분한","almost":"거의","often":"자주","less":"더 적은, 덜","more":"더 많은, 더","everyone":"모든 사람","anyone":"누구든지, 누군가","something":"무엇인가","nothing":"아무것도 없음","everything":"모든 것","anything":"무엇이든, 무엇인가","until":"~까지","during":"~동안","against":"~에 반대하여, ~에 기대어","around":"~주위에, 대략","under":"~아래에","above":"~위에","along":"~을 따라","across":"~을 가로질러, ~건너편에","later":"나중에","earlier":"앞서, 더 일찍","went":"갔다","seen":"본, 보여진","saw":"보았다","told":"말했다, 알려 주었다","said":"말했다","brought":"가져왔다","took":"가져갔다, 시간이 걸렸다","got":"얻었다, ~하게 됐다","gave":"주었다","found":"찾았다, 발견했다","felt":"느꼈다","left":"떠났다, 남겨 두었다, 왼쪽","knew":"알고 있었다","own":"자기 자신의, 소유하다","such":"그러한","many":"많은","wherever":"어디든, 어디에서든","whether":"~인지 아닌지","whom":"누구를, 누구에게","whose":"누구의, ~의","although":"비록 ~이지만","unless":"~하지 않는 한","rather":"오히려, 다소","perhaps":"아마도","probably":"아마","already":"이미","really":"정말, 실제로","together":"함께","either":"어느 쪽이든, ~도 아니다","toward":"~쪽으로","among":"~중에서","outside":"밖에, 밖","inside":"안에, 내부","beyond":"~너머, ~을 넘어서","herself":"그녀 자신","himself":"그 자신","itself":"그것 자체","themselves":"그들 자신","yourself":"너 자신","ourselves":"우리 자신","myself":"나 자신"},
  a:'하나의, 어떤',an:'하나의, 어떤',the:'그',i:'나',you:'너, 당신',he:'그',she:'그녀',it:'그것',we:'우리',they:'그들',
  me:'나를, 나에게',him:'그를, 그에게',her:'그녀를, 그녀의',them:'그들을, 그들에게',us:'우리를, 우리에게',
  my:'나의',your:'너의, 당신의',his:'그의',its:'그것의',our:'우리의',their:'그들의',
  this:'이것, 이',that:'저것, 그, ~라는',these:'이것들, 이',those:'저것들, 그',
  am:'~이다, ~에 있다',is:'~이다, ~에 있다',are:'~이다, ~에 있다',was:'~이었다, ~에 있었다',were:'~이었다, ~에 있었다',
  be:'~이다, ~에 있다',been:'~이었다, ~에 있었다',being:'~인 상태, ~하는 중',
  have:'가지다, ~했다',has:'가지다, ~했다',had:'가지고 있었다, ~했었다',do:'하다',does:'하다',did:'했다',
  can:'~할 수 있다',could:'~할 수 있었다, ~할 수도 있다',will:'~할 것이다',would:'~할 것이다, ~하곤 했다',
  should:'~하는 것이 좋다, ~해야 한다',must:'~해야 한다',may:'~할 수도 있다',might:'~할 수도 있다',
  "i'm":'나는 ~이다',"you're":'너는 ~이다',"he's":'그는 ~이다',"she's":'그녀는 ~이다',"it's":'그것은 ~이다',"we're":'우리는 ~이다',"they're":'그들은 ~이다',"can't":'~할 수 없다',"don't":'~하지 않는다',"doesn't":'~하지 않는다',"didn't":'~하지 않았다',"isn't":'~이 아니다',"aren't":'~이 아니다',"wasn't":'~이 아니었다',"weren't":'~이 아니었다',"won't":'~하지 않을 것이다',"wouldn't":'~하지 않을 것이다',"couldn't":'~할 수 없었다',"shouldn't":'~하면 안 된다',"haven't":'아직 ~하지 않았다',"hasn't":'아직 ~하지 않았다',not:'~하지 않다',and:'그리고, ~와',or:'또는',but:'하지만',if:'만약 ~라면',because:'~ 때문에',
  as:'~로서, ~할 때, ~처럼',than:'~보다',then:'그때, 그다음에',so:'그래서, 매우',though:'비록 ~이지만',
  to:'~에, ~하기 위해',of:'~의',in:'~안에, ~에서',on:'~위에, ~에',at:'~에',for:'~을 위해, ~동안',
  from:'~에서, ~부터',with:'~와 함께, ~을 써서',by:'~에 의해, ~옆에, ~까지',without:'~없이',
  about:'~에 관하여, 약',into:'~안으로',out:'밖으로',up:'위로',down:'아래로',
  what:'무엇, ~하는 것',who:'누구, ~하는 사람',which:'어느 것, ~하는 것',where:'어디, ~하는 곳',
  when:'언제, ~할 때',why:'왜, ~하는 이유',how:'어떻게, ~하는 방법'
}));

const passiveMeanings = new Map([
  ["cleaned","청소되다"],
  ["challenged","도전받다, 위협받다"],
  ["played","진행되다, 연주되다"],
  ["made","만들어지다"],
  ["used","사용되다"],
  ["needed","필요하다"],
  ["allowed","허용되다"],
  ["called","불리다"],
  ["seen","보이다"],
  ["left","남겨지다"],
  ["done","이루어지다"],
  ["kept","유지되다"],
  ["lost","사라지다, 잃게 되다"],
  ["connected","연결되다"],
  ["shared","공유되다"],
  ["linked","연결되다"],
  ["put","놓이다"],
  ["asked","요청받다, 질문받다"],
  ["described","묘사되다"],
  ["treated","대우받다, 취급되다"],
  ["accepted","받아들여지다"],
  ["checked","확인되다"],
  ["built","지어지다"],
  ["measured","측정되다"],
  ["repeated","반복되다"],
  ["tested","검사되다"],
  ["known","알려지다"],
  ["expected","예상되다"],
  ["caught","붙잡히다"],
  ["taken","옮겨지다"],
  ["told","듣게 되다, 전달받다"],
  ["judged","판단되다"],
  ["presented","제시되다"],
  ["spoken","말해지다, 사용되다"],
  ["carried","운반되다"],
  ["removed","제거되다"],
  ["set","정해지다, 놓이다"],
  ["changed","바뀌다"],
  ["shown","제시되다, 보이다"],
  ["paid","지불되다, 보수를 받다"],
  ["stored","보관되다"],
  ["affected","영향을 받다"],
  ["released","공개되다, 풀려나다"],
  ["followed","뒤에 이어지다"],
  ["chosen","선택되다"],
  ["read","읽히다"],
  ["written","쓰이다"],
  ["recognized","인정되다"],
  ["saved","저장되다, 구조되다"],
  ["based","근거를 두다"],
  ["studied","연구되다"],
  ["compared","비교되다"],
  ["noticed","눈에 띄다"],
  ["arranged","배치되다"],
  ["shaped","형성되다"],
  ["cut","잘리다"],
  ["fixed","고쳐지다"],
  ["protected","보호되다"],
  ["attached","붙다, 부착되다"],
  ["named","이름이 붙다"],
  ["remembered","기억되다"],
  ["considered","~로 여겨지다"],
  ["given","주어지다"],
  ["heard","들리다"],
  ["found","발견되다"],
  ["sold","팔리다"],
  ["taught","배우게 되다, 가르침을 받다"],
  ["brought","가져와지다"],
  ["broken","깨지다"],
  ["sent","보내지다"],
  ["filled","채워지다"],
  ["covered","덮이다"],
  ["opened","열리다"],
  ["closed","닫히다"],
  ["hidden","숨겨지다"],
  ["decided","결정되다"],
  ["included","포함되다"],
  ["designed","설계되다"],
  ["created","만들어지다"],
  ["developed","개발되다"],
  ["produced","생산되다"],
  ["printed","인쇄되다"],
  ["collected","수집되다"],
  ["explained","설명되다"],
  ["reported","보고되다"],
  ["controlled","통제되다"],
  ["selected","뽑히다"],
  ["replaced","교체되다"],
  ["moved","옮겨지다"],
  ["forced","~하도록 강요받다"],
  ["placed","놓이다"],
  ["held","열리다, 붙들리다"]
]);
const gerundMeanings = new Map([
  ["making","만드는"],
  ["being","~인"],
  ["giving","주는"],
  ["looking","보는"],
  ["using","사용하는"],
  ["having","가지는"],
  ["thinking","생각하는"],
  ["knowing","아는"],
  ["asking","묻는"],
  ["deciding","결정하는"],
  ["changing","바꾸는"],
  ["learning","배우는"],
  ["seeing","보는"],
  ["keeping","유지하는"],
  ["taking","가져가는"],
  ["showing","보여 주는"],
  ["speaking","말하는"],
  ["doing","하는"],
  ["saying","말하는"],
  ["finding","찾는"],
  ["choosing","고르는"],
  ["getting","얻는"],
  ["working","일하는"],
  ["buying","사는"],
  ["hearing","듣는"],
  ["living","사는"],
  ["trying","시도하는"],
  ["waiting","기다리는"],
  ["becoming","~이 되는"],
  ["sharing","나누는"],
  ["watching","보는"],
  ["moving","움직이는"],
  ["staying","머무는"],
  ["drawing","그리는"],
  ["treating","대하는"],
  ["listening","듣는"],
  ["helping","돕는"],
  ["studying","공부하는"],
  ["playing","노는, 연주하는"],
  ["eating","먹는"],
  ["meeting","만나는"],
  ["putting","놓는"],
  ["noticing","알아차리는"],
  ["leaving","떠나는"],
  ["feeling","느끼는"],
  ["protecting","보호하는"],
  ["spending","쓰는"],
  ["acting","행동하는"],
  ["going","가는"],
  ["coming","오는"],
  ["cleaning","청소하는"],
  ["reading","읽는"],
  ["writing","쓰는"],
  ["running","달리는"],
  ["walking","걷는"],
  ["following","따라가는"],
  ["carrying","옮기는"],
  ["building","짓는"],
  ["returning","돌아오는"],
  ["starting","시작하는"],
  ["ending","끝나는"],
  ["missing","놓치는"],
  ["remembering","기억하는"],
  ["explaining","설명하는"],
  ["believing","믿는"],
  ["accepting","받아들이는"],
  ["avoiding","피하는"],
  ["practicing","연습하는"],
  ["planning","계획하는"],
  ["improving","개선하는"],
  ["growing","자라는"],
  ["holding","잡고 있는"],
  ["joining","참여하는"],
  ["checking","확인하는"],
  ["paying","지불하는"],
  ["testing","검사하는"],
  ["repairing","수리하는"],
  ["calling","부르는"],
  ["wearing","입고 있는"],
  ["falling","떨어지는"],
  ["sleeping","자는"],
  ["sitting","앉아 있는"],
  ["standing","서 있는"],
  ["talking","이야기하는"],
  ["winning","이기는"],
  ["losing","잃는"],
  ["teaching","가르치는"],
  ["selling","파는"]
]);
const beForms = /^(?:am|is|are|was|were|be|been|being)$/;
const pastBeForms = /^(?:was|were)$/;
const gerundPrepositions = /^(?:about|after|at|before|by|for|from|in|into|of|on|through|with|without)$/;
const gerundVerbs = /^(?:enjoy(?:s|ed)?|avoid(?:s|ed)?|finish(?:es|ed)?|keep(?:s)?|kept|consider(?:s|ed)?|suggest(?:s|ed)?|practice(?:s|d)?|mind(?:s|ed)?|admit(?:s|ted)?|imagine(?:s|d)?)$/;

function grammarPhraseMeaning(key,nextWord) {
  const expression = fixedExpressions.find(([pattern]) => pattern.test(key));
  if (expression) return expression[1];
  const [first,second,...rest] = key.split(' ');
  if (!beForms.test(first)) return '';
  if (rest.length) {
    if (second === 'being') {
      const passive = grammarPhraseMeaning('being ' + rest.join(' '),nextWord);
      if (passive) return passive.split(', ').map(gloss => gloss.replace(/다$/,'는 중이다')).join(' / ');
    }
    if (second === 'used' && rest.join(' ') === 'to' && gerundMeanings.has(nextWord)) return '~하는 데 익숙하다';
    if (second === 'made' && rest.join(' ') === 'up') return '지어내다, 꾸며지다';
    if (second === 'left' && rest.join(' ') === 'out') return '빠지다, 제외되다';
    if (second === 'based' && rest.join(' ') === 'on') return '~에 근거하다';
    if (second === 'set' && rest.join(' ') === 'aside') return '따로 남겨지다';
    if (second === 'put' && rest.join(' ') === 'together') return '합쳐지다, 조립되다';
    if (second === 'put' && rest.join(' ') === 'into use') return '사용되기 시작하다';
    return '';
  }
  const passive = passiveMeanings.get(second);
  if (passive) {
    return pastBeForms.test(first)
      ? passive.replace(/되다$|지다$|받다$/g,ending => ({되다:'되었다',지다:'졌다',받다:'받았다'})[ending])
      : passive;
  }
  if (second === 'being') return '';
  const progressive = gerundMeanings.get(second);
  return progressive ? progressive.split(', ').map(gloss => gloss + ' 중이다').join(' / ') : '';
}

function gerundMeaning(word,previousWord,wordBeforePrevious) {
  const gerund = gerundMeanings.get(word);
  const prepositionalTo = previousWord === 'to' && /^(?:forward|used|object|objects|objected|accustomed)$/i.test(wordBeforePrevious || '');
  if (!gerund || !(prepositionalTo || gerundPrepositions.test(previousWord) || gerundVerbs.test(previousWord))) return '';
  return gerund.split(', ').map(gloss => gloss + ' 것').join(' / ');
}

function vocabularyKey(text) {
  return text.toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ').trim();
}

function lookupWord(text,local) {
  const key = vocabularyKey(text);
  const own = local.get(key);
  if (own) return [text,own[1],own[2]];
  if (basicMeanings.has(key)) return [text,basicMeanings.get(key),null];
  const direct = sharedReadingVocabulary.get(key);
  if (direct) return [text,direct.map(([meaning]) => meaning).join(' / '),direct[0][1]];
  const baseWord = key.replace(/(?:'s|')$/,'');
  const roots = [];
  if (/ies$/.test(baseWord)) roots.push(baseWord.slice(0,-3) + 'y');
  if (/s$/.test(baseWord)) roots.push(baseWord.slice(0,-1));
  if (/es$/.test(baseWord)) roots.push(baseWord.slice(0,-2));
  if (/(?:ed|ing)$/.test(baseWord)) {
    const base = baseWord.replace(/(?:ed|ing)$/,'');
    roots.push(base,base + 'e');
    if (/(.)\1$/.test(base)) roots.push(base.slice(0,-1));
  }
  const root = [baseWord,...roots].find(candidate => candidate.length > 2 && (local.has(candidate) || sharedReadingVocabulary.has(candidate)));
  const meaning = local.get(root)?.[1] || sharedReadingVocabulary.get(root)?.map(([gloss]) => gloss).join(' / ') || '';
  return [text,meaning,null];
}

function vocabularyParts(text,local) {
  const tokens = [...text.matchAll(/[A-Za-z]+(?:['’\-][A-Za-z]+)*/g)];
  const parts = [];
  let offset = 0;
  for (let index = 0; index < tokens.length;) {
    const start = tokens[index].index;
    if (start > offset) parts.push(text.slice(offset,start));
    const previous = tokens[index - 1];
    const previousWord = previous && /^\s+$/.test(text.slice(previous.index + previous[0].length,start))
      ? vocabularyKey(previous[0]) : '';
    let count = 1;
    let entry;
    for (let size = Math.min(5,tokens.length - index); size > 1; size--) {
      const last = tokens[index + size - 1];
      const literal = text.slice(start,last.index + last[0].length);
      if (!/^[A-Za-z'’\-\s]+$/.test(literal)) continue;
      const key = vocabularyKey(literal);
      const following = tokens[index + size];
      const nextWord = following && /^\s+$/.test(text.slice(last.index + last[0].length,following.index))
        ? vocabularyKey(following[0]) : '';
      const meaning = grammarPhraseMeaning(key,nextWord);
      const words = key.split(' ');
      const nominal = size === 2 && gerundMeaning(words[1],words[0]);
      const source = !nominal && local.get(key);
      if (!meaning && !source) continue;
      entry = [literal,meaning || source[1],source?.[2] ?? null];
      count = size;
      break;
    }
    const token = tokens[index][0];
    const nominal = gerundMeaning(vocabularyKey(token),previousWord,tokens[index - 2]?.[0]);
    if (!entry) {
      entry = lookupWord(token,local);
      if (nominal) entry[1] = nominal;
    }
    parts.push(entry);
    const last = tokens[index + count - 1];
    offset = last.index + last[0].length;
    index += count;
  }
  if (offset < text.length) parts.push(text.slice(offset));
  return parts;
}

function vocabularyText(node,text,local) {
  node.append(...vocabularyParts(text,local).map(part =>
    typeof part === 'string' ? part : wordButton(part)));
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

function chunks(sentence,vocabulary) {
  const tokens = [...sentence.matchAll(/\S+/g)];
  const words = tokens.map(token => token[0]);
  if (words.length < 5) return sentence;
  const terms = words.map(word => word.toLowerCase().replace(/^[("'“‘]+|[.,!?;:)"'”’]+$/g,''));
  const determiners = /^(?:a|an|the|this|that|these|those|my|your|his|her|its|our|their|some|any|each|every|another|both|no|such|many|much|few|several)$/;
  const pronouns = /^(?:i|you|he|she|it|we|they|someone|anyone|everyone|something|anything|nothing)$/;
  const auxiliaries = /^(?:am|is|are|was|were|be|been|being|can|could|may|might|must|shall|should|will|would|do|does|did|have|has|had)(?:n't)?$/;
  const prepositions = /^(?:about|above|across|after|against|along|among|around|as|at|before|behind|below|between|by|despite|during|for|from|in|inside|into|of|off|on|onto|out|over|past|since|through|throughout|to|toward|under|until|up|upon|with|within|without)$/;
  const linkers = /^(?:and|or|but|yet|so|than|when|whenever|where|whether|while|who|whose|which|what|why|how|if|unless|although|because|once)$/;
  const verbs = /^(?:accept|add|affect|allow|appear|ask|avoid|becom|begin|believ|belong|bring|build|call|care|chang|choos|com|compar|consider|continu|creat|decid|describ|develop|disappear|discover|do|draw|encourag|end|expect|explain|fac|feel|felt|find|follow|forg|form|get|giv|go|grow|happen|hear|help|hold|includ|increas|influenc|involv|join|keep|know|learn|leav|let|lik|liv|look|los|mak|mean|meet|mov|need|notic|offer|open|pay|play|point|prefer|preserv|prevent|provid|put|reach|read|receiv|reduc|relat|remain|remember|replac|requir|rais|respond|return|run|say|seem|see|send|serv|show|sit|sound|speak|spend|stand|start|stay|stop|studi|study|suggest|support|tak|talk|teach|tell|thank|think|told|took|treat|tri|try|turn|understand|us|valu|view|visit|wait|want|watch|went|work|writ)(?:e|es|s|ed|d|ing|t|en|n|ne)?$/;
  const fixed = /\b(?:(?:am|is|are|was|were|be|been|being) about to|(?:i'm|he's|she's|it's|we're|you're|they're) about to|look(?:s|ed|ing)? forward to|(?:take|takes|took|taken|taking) care of|a lot of|a number of|at (?:all|first|last|least|once|the same time)|as (?:a result|long as|soon as|well as)|because of|both sides|by the way|each other|even (?:if|when|though)|for (?:example|instance)|in (?:addition to|front of|order to|spite of|fact)|instead of|kind of|more than|no longer|one another|out of|rather than|such as|used to|have to|has to|had to|going to|able to|according to|due to|look(?:s|ed|ing)? (?:at|for|after|up)|take(?:s|n)? (?:care of|part in|place)|pay(?:s|ing)? attention to)\b/g;
  const joined = terms.join(' ');
  const protectedBreaks = new Set();
  let offset = 0;
  let boundaryIndex = 1;
  for (const part of vocabularyParts(sentence,vocabulary)) {
    const end = offset + (typeof part === 'string' ? part.length : part[0].length);
    while (boundaryIndex < tokens.length && tokens[boundaryIndex].index < end) {
      if (typeof part !== 'string' && tokens[boundaryIndex].index > offset) protectedBreaks.add(boundaryIndex);
      boundaryIndex++;
    }
    offset = end;
  }
  for (let index = 1; index < terms.length; index++) {
    if (!/[,.;:!?]$/.test(words[index - 1]) && gerundMeaning(terms[index],terms[index - 1],terms[index - 2])) {
      protectedBreaks.add(index);
    }
  }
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
    if (protectedBreaks.has(index)) return -Infinity;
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
  const vocabulary = new Map(passage.words.map(word => [vocabularyKey(word[0]),word]));
  const fullText = byId('fullText');
  fullText.replaceChildren();
  passage.sentences.forEach(([sentence]) => {
    const paragraph = element('p','sentence full-sentence');
    paragraph.lang = 'en';
    vocabularyText(paragraph,sentence,vocabulary);
    fullText.append(paragraph);
  });
  byId('passageWords')?.closest('details')?.remove();
  replace(byId('sentences'),...passage.sentences.map(([english,korean,audio],index) => {
    const card = element('article','card');
    const row = element('div','reading');
    const listen = element('button','number',String(index + 1).padStart(2,'0'));
    listen.type = 'button';
    listen.setAttribute('aria-label',(index + 1) + '번 문장 듣기');
    listen.onclick = () => speak(audio);
    const line = element('p','sentence');
    line.lang = 'en';
    vocabularyText(line,english,vocabulary);
    row.append(listen,line);
    card.append(row);
    const split = element('p','chunk');
    split.lang = 'en';
    vocabularyText(split,chunks(english,vocabulary),vocabulary);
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
      speak(audio,english);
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
byId('close').onclick = () => closeWord(true);
byId('selection').onkeydown = event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeWord(true);
  }
};
byId('save').onclick = () => {
  if (!selectedWord) return;
  const [english,korean,audio] = selectedWord;
  const meaning = korean || customMeaning.value.trim();
  if (!meaning) return;
  const book = books[Number(byId('destination').value)];
  if (book.words.some(word => vocabularyKey(word[0]) === vocabularyKey(english) && word[1] === meaning)) {
    notify('이미 단어장에 있는 표현이에요.');
    return;
  }
  book.words.push([english,meaning,audio]);
  if (!store(keys.books,books)) {
    book.words.pop();
    return;
  }
  notify('단어장에 추가했어요.');
  closeWord(true);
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

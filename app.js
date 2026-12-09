const byId = id => document.getElementById(id);
const keys = {
  books:'reading4:books',
  progress:'reading4:progress',
  resume:'reading4:resume'
};
const skillNames = ['주제 찾기','문장 의미 추론'];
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
  const complementEnds = new Set();
  const nounModifiers = /^(?:additional|basic|better|certain|close|common|different|distant|early|economic|entire|final|first|former|fresh|full|general|good|great|high|human|important|large|last|later|likely|local|long|low|main|major|modern|natural|new|next|old|ordinary|original|other|own|particular|personal|previous|possible|present|private|public|real|recent|regular|right|same|short|similar|single|small|social|special|strong|whole|young)$/;
  const degreeWords = /^(?:almost|especially|fairly|highly|particularly|quite|rather|really|so|too|very)$/;
  const nounQuantifiers = /^(?:all|both|each|every|few|many|much|several|one|two|three|four|five)$/;
  const articles = /^(?:a|an|the)$/;
  const noNounAfter = /^(?:and|or|but|than|then|there|here|not)$/;
  const nounStarts = word => determiners.test(word) || nounQuantifiers.test(word);
  const phrasalVerbs = [
    [/^(?:point|points|pointed|pointing|stand|stands|stood|standing|leave|leaves|left|leaving|find|finds|found|finding|work|works|worked|working|figure|figures|figured|figuring)$/,'out'],
    [/^(?:take|takes|took|taken|taking|bring|brings|brought|bringing|put|puts|putting)$/,'in'],
    [/^(?:take|takes|took|taken|taking)$/,'place'],
    [/^(?:take|takes|took|taken|taking)$/,'on'],
    [/^(?:pick|picks|picked|picking|give|gives|gave|given|giving|look|looks|looked|looking|set|sets|setting)$/,'up'],
    [/^(?:depend|depends|depended|depending|rely|relies|relied|relying|focus|focuses|focused|focusing|concentrate|concentrates|concentrated|concentrating)$/,'on'],
    [/^(?:belong|belongs|belonged|belonging|refer|refers|referred|referring|respond|responds|responded|responding|listen|listens|listened|listening)$/,'to']
  ];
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

  for (let index = 1; index < terms.length; index++) {
    const before = terms[index - 1];
    const after = terms[index];
    if (/[,.;:!?]["”’)]*$/.test(words[index - 1])) continue;
    const next = terms[index + 1];
    const punctuation = /^[—–-]$/.test(words[index]);
    if (punctuation) continue;
    const nounCandidate = !linkers.test(after) && !prepositions.test(after) && !auxiliaries.test(after)
      && !noNounAfter.test(after) && !pronouns.test(after);
    const startsNoun = articles.test(before) || /^(?:my|your|his|her|its|our|their|every|another|each)$/i.test(before);
    const modifierContinuing = (nounModifiers.test(before) || nounQuantifiers.test(before))
      && (nounStarts(terms[index - 2]) || nounModifiers.test(terms[index - 2]) || prepositions.test(terms[index - 2]));
    const modifierStartsNoun = nounModifiers.test(before) && (nounModifiers.test(after) || /(?:ness|tion|ment|ship|ity|ance|ence|ists|ers|ures|ions|gies)$/.test(after));
    const prepHasObject = prepositions.test(before) && (pronouns.test(after) || nounStarts(after)
      || /^(?:me|him|her|us|them|whom|what|which|whether|how|where|when|who)$/.test(after))
      && !auxiliaries.test(after);
    const clauseStarts = /^(?:that|whether|who|which)$/.test(before)
      && (pronouns.test(after) || nounStarts(after) || /^(?:there|people|someone)$/i.test(after) || auxiliaries.test(after));
    const ambiguousNoun = /^(?:change|changes|care|form|forms|meaning|meanings|meeting|meetings|point|points|record|records|role|roles|work|works)$/;
    const pronounIsSubject = /^(?:i|you|he|she|we|they|it)$/.test(before)
      && (auxiliaries.test(after) || verbs.test(after)) && index > 1
      && !prepositions.test(terms[index - 2]) && !/[,.;:!?]["”’)]*$/.test(words[index - 2]);
    if ((startsNoun && nounCandidate) || (modifierContinuing && nounCandidate
        && (!verbs.test(after) || (nounModifiers.test(before) && ambiguousNoun.test(after))))
      || (modifierStartsNoun && nounCandidate) || (degreeWords.test(before) && nounCandidate)
      || (/^(?:all|both|half)$/.test(before) && determiners.test(after))
      || pronounIsSubject || prepHasObject || clauseStarts || phrasalVerbs.some(([verb,particle]) => particle === after && verb.test(before))
      || (/^(?:often|also|usually|sometimes|never|always|still|already|just)$/.test(before)
        && (auxiliaries.test(after) || verbs.test(after)) && !nounStarts(next))) protectedBreaks.add(index);
  }
  for (let index = 1; index < terms.length; index++) {
    if (terms[index] !== 'with' || !/^(?:deal|deals|dealt|dealing)$/.test(terms[index - 1])) continue;
    if (!/\w$/.test(words[index - 1])) continue;
    protectedBreaks.add(index);
    if (/^(?:it|him|her|us|them|me|you|this|that)$/.test(terms[index + 1])) {
      protectedBreaks.add(index + 1);
      complementEnds.add(index + 2);
    }
  }

  function boundary(index) {
    if (index === words.length) return 0;
    const before = terms[index - 1];
    const after = terms[index];
    if (/[,:;]["”’)]*$/.test(words[index - 1])) return 8;
    if (protectedBreaks.has(index)) return -Infinity;
    if (complementEnds.has(index) && auxiliaries.test(after)) return 10;
    if (auxiliaries.test(before) || /^(?:not|never|very|quite|really|only|too|just|almost|especially|still|no)$/.test(before)) return -13;
    if (prepositions.test(before) || linkers.test(before)) return -13;
    if (determiners.test(before) && !(before === 'that' && (pronouns.test(after) || determiners.test(after)))) return -15;
    if (before === 'also' && verbs.test(after)) return -7;
    if (/^[—–-]$/.test(words[index]) || /^[—–-]$/.test(words[index - 1])) return -12;
    if (after === 'even' && /^(?:if|when|though)$/.test(terms[index + 1])) return 9;
    if (after === 'that' && (determiners.test(terms[index + 1]) || pronouns.test(terms[index + 1]) || /ing$/.test(terms[index + 1] || ''))) return 7;
    if (linkers.test(after)) return 7;
    if (prepositions.test(after)) {
      if (after === 'of') return -13;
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
    for (let start = Math.max(0,end - 18); start < end; start++) {
      const length = end - start;
      if (words.slice(start,end - 1).some((word,offset) =>
        /[;:]$/.test(word) || (/,["”’)]*$/.test(word) && pronouns.test(terms[start + offset + 1])))) continue;
      const lengthScore = [0,-12,-1,2,2,0,-3,-7,-12,-18,-25,-33][length] ?? -33 - (length - 11) * 10;
      const score = scores[start] + lengthScore + breakScore - (start ? 2 : 0);
      if (score > scores[end]) {
        scores[end] = score;
        previous[end] = start;
      }
    }
  }

  const phrases = [];
  for (let end = words.length; end > 0; end = previous[end]) {
    if (!Number.isFinite(scores[end])) return sentence;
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

const authoredReadingQuestions = new Map([
  ['2023-2-03/20',[
    {
      choices:[
        '같은 일이라도 받아들이는 태도와 접근 방식을 바꾸면 더 수월하게 해낼 수 있다.',
        '친구와 일을 나눌 때는 각자에게 돌아가는 일의 양을 같게 하는 것이 중요하다.',
        '하기 싫은 일은 감정이 가라앉을 때까지 미뤄 두는 편이 효과적이다.',
        '작은 일도 어렵게 느껴지는 이유는 주로 필요한 기술이나 경험이 부족하기 때문이다.',
        '갈등을 줄이려면 서로의 기분을 이야기하기 전에 일의 순서를 먼저 정해야 한다.'
      ],
      explanation:'일의 양은 거의 변하지 않아도 감정을 인정하고 접근 방식을 바꾸면 일이 수월해질 수 있다는 점이 사례 전체를 관통해요.'
    },
    {
      quote:'The work has changed very little, but the way the student deals with it has changed.',
      choices:[
        '일의 양이 비슷해도 학생의 태도와 해결 방법이 달라지면 결과도 달라질 수 있다.',
        '학생이 느끼는 어려움은 교실 청소의 범위를 줄였기 때문에 사라진다.',
        '학생이 일을 대하는 방식의 변화는 청소가 끝난 뒤에야 의미가 생긴다.',
        '청소 순서를 바꾸는 것보다 감정을 숨기고 맡은 일을 해내는 것이 중요하다.',
        '같은 작업을 반복해 기술이 익숙해지면 친구와의 협력이 필요 없어질 수 있다.'
      ],
      explanation:'앞에서 학생은 감정을 인정하고 청소 순서와 협력 방식을 바꿔요. 대비되는 것은 일의 크기와 학생의 접근 방식이에요.'
    }
  ]],
  ['2023-2-03/21',[
    {
      choices:[
        '자원이 부족할 때 가장 시급한 곳부터 개선하면 실질적인 변화와 다음 단계의 근거를 마련할 수 있다.',
        '공공사업은 모든 학교에 동일한 기준을 적용할 재원이 확보된 뒤 시작해야 한다.',
        '공공사업의 성패는 첫 계획을 얼마나 충실하게 실행했는지로 판단해야 한다.',
        '마을이 깨끗한 식수를 제공하려면 수도관 교체보다 유지비 절감이 먼저다.',
        '학부모의 의견이 나뉘는 사업에서는 자금 문제보다 의견 합의가 더 중요하다.'
      ],
      explanation:'두 학교부터 고치는 사례는 한정된 자원으로 우선순위를 정하고, 초기 결과를 후속 개선에 활용하는 방법을 보여 줘요.'
    },
    {
      quote:'It can use what it learns from the first repairs to plan the next ones.',
      choices:[
        '먼저 진행한 수리의 경험과 결과를 바탕으로 이후 학교의 수리를 더 잘 계획할 수 있다.',
        '처음 두 학교의 수도관 교체가 성공하면 나머지 학교에는 추가 점검이 필요 없다.',
        '같은 방법으로 수리하려면 첫 두 학교에 쓴 예산부터 다시 확보해야 한다.',
        '먼저 수리한 학교와 나머지 학교의 배관 상태가 같다는 점을 확인해야 한다.',
        '첫 수리의 효과는 이후 학교에도 같은 일정과 비용을 적용할 수 있음을 보여 준다.'
      ],
      explanation:'첫 단계는 문제를 일부 해결하는 동시에 다음 단계에서 쓸 정보를 제공해요.'
    }
  ]],
  ['2023-2-03/22',[
    {
      choices:[
        "환경과 수요가 바뀌면 과거에 성공했던 방식을 쓰더라도 새 기술과 방법을 배워야 한다.",
        "품질이 좋은 제품을 꾸준히 만들면 고객의 요구가 바뀌어도 경쟁력을 지킬 수 있다.",
        "새 도구를 도입할 때는 기존 업무 방식 전체를 한꺼번에 바꾸는 것이 가장 효과적이다.",
        "직장에서 컴퓨터를 잘 쓰려면 먼저 여러 프로그램을 동시에 배워야 한다.",
        "고객의 새로운 요구를 파악하려면 경쟁 업체의 제품을 그대로 따라 만드는 것이 중요하다."
      ],
      explanation:"환경과 수요가 바뀌면 과거에 성공했던 방식을 쓰더라도 새 기술과 방법을 배워야 한다."
    },
    {
      quote:"Even customers who liked those bags may begin to buy elsewhere.",
      choices:[
        "기존 제품을 좋아하던 고객도 새로 생긴 필요를 충족해 주는 제품으로 옮겨 갈 수 있다.",
        "기존 고객은 성능보다 낮은 가격을 우선하기 때문에 다른 가게를 찾을 것이다.",
        "학생들이 컴퓨터를 들고 다니기 시작하면 가방을 구매하는 고객 자체가 줄어들 것이다.",
        "가방 디자인을 바꾸지 않아도 충성 고객은 많아지고 신규 고객만 다른 가게로 갈 것이다.",
        "오래된 가방은 학생들의 새 요구와 무관하게 품질이 떨어져 인기를 잃을 것이다."
      ],
      explanation:"기존 제품을 좋아하던 고객도 새로 생긴 필요를 충족해 주는 제품으로 옮겨 갈 수 있다."
    }
  ]],
  ['2023-2-03/23',[
    {
      choices:[
        "과일과 건강의 관계는 섭취량과 전체 식단을 함께 보아야 하며, 연구에서 보인 관련성을 곧바로 원인으로 해석할 수 없다.",
        "뇌 건강에는 개인의 생활 습관보다 과일 섭취량이 더 큰 영향을 준다.",
        "여러 연구에서 비슷한 결과가 나왔으므로 누구에게나 동일한 과일 섭취 기준을 적용할 수 있다.",
        "과일의 건강상 이점은 주로 뇌의 기억 기능을 강화하는 데 있다.",
        "과일의 종류가 달라도 하루에 먹는 양이 같으면 식단 전체의 효과는 비슷하다."
      ],
      explanation:"과일과 건강의 관계는 섭취량과 전체 식단을 함께 보아야 하며, 연구에서 보인 관련성을 곧바로 원인으로 해석할 수 없다."
    },
    {
      quote:"The results do not tell us what happens if one person changes what they eat.",
      choices:[
        "집단에서 관찰된 관계만으로는 개인이 식단을 바꿨을 때 어떤 변화가 일어날지 단정할 수 없다.",
        "연구 결과가 다른 연령대에 적용되지는 않지만 참가자의 식단 효과는 확실히 입증됐다.",
        "한 사람의 식단을 분석하려면 섭취량보다 뇌 구조부터 비교해야 한다.",
        "개인의 과일 섭취량을 바꾸면 연구에서 관찰된 관계와 반대 결과가 반드시 나온다.",
        "다른 생활 습관을 함께 살펴보아도 식단 변화의 효과를 연구할 수는 없다."
      ],
      explanation:"집단에서 관찰된 관계만으로는 개인이 식단을 바꿨을 때 어떤 변화가 일어날지 단정할 수 없다."
    }
  ]],
  ['2023-2-03/24',[
    {
      choices:[
        "성공 뒤에 받는 주목은 동기가 될 수 있지만, 기대에 얽매이면 실수에서 배우고 성장하기 어려워진다.",
        "경기 성적을 높이려면 팬들이 선수의 선택을 평가하도록 장려해야 한다.",
        "초보 선수는 실수를 하기 쉽기 때문에 새로운 동작의 연습을 성공 이후로 미루는 편이 좋다.",
        "유명해진 선수에게 중요한 것은 자신의 약점을 드러내지 않으면서 좋은 본보기가 되는 것이다.",
        "관중의 평가를 듣지 않고 코치의 지시만 따르는 것이 성장하는 가장 확실한 방법이다."
      ],
      explanation:"성공 뒤에 받는 주목은 동기가 될 수 있지만, 기대에 얽매이면 실수에서 배우고 성장하기 어려워진다."
    },
    {
      quote:"The same attention that comes with winning can then make it harder to improve.",
      choices:[
        "승리 뒤의 관심이 실수에 대한 부담으로 바뀌면 선수는 성장에 필요한 시도를 피하게 될 수 있다.",
        "좋은 성적을 얻은 선수는 기술이 이미 완성되어 연습을 통해 발전하기 어렵다.",
        "관중은 선수의 실수가 많아질수록 그 선수에게 관심을 더 많이 보인다.",
        "선수가 발전하기 어려운 주된 이유는 팬의 관심으로 훈련 시간이 줄기 때문이다.",
        "코치와 솔직하게 대화하면 모든 팬이 자신의 기대를 바꾸게 된다는 뜻이다."
      ],
      explanation:"승리 뒤의 관심이 실수에 대한 부담으로 바뀌면 선수는 성장에 필요한 시도를 피하게 될 수 있다."
    }
  ]],
  ['2023-2-03/29',[
    {
      choices:[
        "예측하기 어려운 징후는 주의를 끌어 행동을 준비하게 하며, 원인을 알게 되면 그 반응은 달라진다.",
        "낯선 사물을 피하는 능력은 오늘날보다 오래전 사람의 생존에만 중요했다.",
        "위험한 상황에 대비하는 가장 효과적인 방법은 경험을 떠올리기보다 즉시 행동하는 것이다.",
        "사람이 소리에 긴장하는 이유는 소리가 난 공간을 이전부터 위험하다고 여겼기 때문이다.",
        "익숙한 물건도 사람의 집중력을 높이지만 청각 자극의 영향이 더 오래간다."
      ],
      explanation:"예측하기 어려운 징후는 주의를 끌어 행동을 준비하게 하며, 원인을 알게 되면 그 반응은 달라진다."
    },
    {
      quote:"Once a person sees the book on the floor, the room feels ordinary again.",
      choices:[
        "불안을 일으킨 소리의 원인을 확인하면 경계할 필요가 줄어든다는 뜻이다.",
        "책이 바닥에 놓여 있으면 나중에 비슷한 소리가 나도 사람은 그 원인을 조사하지 않는다.",
        "예상하지 못한 소리에 긴장한 경험 때문에 그 방은 이후에도 위험한 장소로 기억된다.",
        "소리를 듣고 방을 둘러보는 행동은 위험 여부를 파악하기에 도움이 되지 않는다는 뜻이다.",
        "익숙한 물건을 보기만 하면 소리의 원인을 모르더라도 경계심은 언제나 사라진다."
      ],
      explanation:"불안을 일으킨 소리의 원인을 확인하면 경계할 필요가 줄어든다는 뜻이다."
    }
  ]],
  ['2023-2-03/30',[
    {
      choices:[
        "예측에 서로 다른 정보를 쓰는 사람과 통계 모형의 판단을 합치면 한쪽이 놓친 부분을 보완할 수 있다.",
        "정보가 꾸준히 쌓이면 판매 기록만으로 매장의 수요를 정확히 예측할 수 있다.",
        "주변 가게가 문을 닫을 때는 컴퓨터 예측 대신 관리자 의견만 따라야 한다.",
        "매장 관리자가 수요를 예측할 때는 예상 고객 수를 실제보다 높게 잡는 편이 좋다.",
        "지난 판매량과 관계없이 평균 주문량을 정해 두면 불확실성을 줄일 수 있다."
      ],
      explanation:"예측에 서로 다른 정보를 쓰는 사람과 통계 모형의 판단을 합치면 한쪽이 놓친 부분을 보완할 수 있다."
    },
    {
      quote:"Each had information the other might miss.",
      choices:[
        "통계 모형은 판매 기록을, 관리자는 인근 가게의 휴업 같은 새 사정을 반영하므로 두 판단이 서로를 보완할 수 있다.",
        "모형과 관리자가 서로 다른 판매 기록을 사용하므로 같아질 때까지 기록을 조정해야 한다.",
        "모형과 관리자의 정보는 같은 내용이라 두 예측을 합쳐도 새로운 점이 없다.",
        "관리자는 과거 판매 자료를 읽을 수 없어서 통계 모형의 주문량을 그대로 따라야 한다.",
        "관리자가 아는 지역 사정은 정량화할 수 없으므로 수요 예측에서 빼야 한다."
      ],
      explanation:"통계 모형은 판매 기록을, 관리자는 인근 가게의 휴업 같은 새 사정을 반영하므로 두 판단이 서로를 보완할 수 있다."
    }
  ]],
  ['2023-2-03/31',[
    {
      choices:[
        "아이들이 스스로 놀이를 만들고 해 보면서 협의하고 선택하며 그 결과를 배운다.",
        "놀이 규칙을 일정하게 유지하려면 어른이 먼저 정해 주는 편이 좋다.",
        "아이들이 놀이에서 독립성을 키우려면 다른 아이들과 합의하기보다 각자 선택해야 한다.",
        "친구와 함께하는 활동보다 혼자 신체적 도전을 해 보는 일이 용기를 키우는 데 더 효과적이다.",
        "아이들이 규칙을 쉽게 따르도록 하려면 모든 상황에 대한 규칙을 미리 만들어 두어야 한다."
      ],
      explanation:"아이들이 스스로 놀이를 만들고 해 보면서 협의하고 선택하며 그 결과를 배운다."
    },
    {
      quote:"Adults can talk about rules or tell children to be brave, but a game gives children a chance to practice making choices for themselves.",
      choices:[
        "놀이는 아이들이 실제 상황에서 결정을 내리고 그 결과를 경험할 기회를 준다.",
        "놀이를 하는 동안에는 어른에게 배운 선택 방법을 그대로 따라야 한다.",
        "자기 선택을 연습하려면 함께 정한 규칙이나 다른 아이의 의견은 고려하지 않아도 된다.",
        "놀이를 통해 배우는 주된 능력은 어른의 지시대로 행동하는 것이다.",
        "아이들은 자신의 결정이 어떤 결과를 가져오는지보다 게임에서 이기는 방법을 배운다."
      ],
      explanation:"놀이는 아이들이 실제 상황에서 결정을 내리고 그 결과를 경험할 기회를 준다."
    }
  ]],
  ['2023-2-03/32',[
    {
      choices:[
        "장부상 매출이 늘어도 실제 현금 유입이나 이익이 늘었는지 따로 살펴야 한다.",
        "광고 공간을 교환하면 별도 계약 없이도 현금 지출과 광고 비용을 함께 줄일 수 있다.",
        "기업의 실적을 비교할 때는 이익보다 광고 매출 규모가 더 정확한 기준이 된다.",
        "광고 교환의 가치는 거래 당사자가 정하므로 재무 실적에 일관되게 반영하기 쉽다.",
        "현금으로 거래하지 않더라도 광고를 많이 하면 기업이 납부해야 할 비용은 감소한다."
      ],
      explanation:"장부상 매출이 늘어도 실제 현금 유입이나 이익이 늘었는지 따로 살펴야 한다."
    },
    {
      quote:"If a bill comes due the next day, the company still needs real money to pay it.",
      choices:[
        "장부에 기록된 광고 매출이 실제로 지불에 쓸 수 있는 돈을 뜻하지는 않는다.",
        "광고 교환은 현금 거래보다 지불 기한을 쉽게 조정할 수 있다는 뜻이다.",
        "매출이 보고된 날과 청구서의 기한이 달라서 회계가 틀렸다는 뜻이다.",
        "기업이 광고 공간의 가격을 정확히 정하면 청구서에 필요한 현금도 확보된다는 뜻이다.",
        "청구서를 지불할 수 있는지는 장부상 이익보다 기업의 광고 규모에서 드러난다는 뜻이다."
      ],
      explanation:"장부에 기록된 광고 매출이 실제로 지불에 쓸 수 있는 돈을 뜻하지는 않는다."
    }
  ]],
  ['2023-2-03/33',[
    {
      choices:[
        "여러 사람이 공유하는 놀이 규칙이나 이야기는 서로 모르는 사람도 참여하고 관계를 맺을 수 있게 한다.",
        "놀이를 오래 즐기려면 참여하는 사람들의 수를 작게 유지해야 한다.",
        "서로 잘 아는 사람만 규칙을 쉽게 익힐 수 있어 새 참여자를 받기 어렵다.",
        "온라인 세계가 오래 지속되려면 현실의 놀이와 다른 규칙을 사용해야 한다.",
        "새로운 지역에서는 기존 집단의 규칙을 바꾸는 것이 낯선 사람을 받아들이는 가장 좋은 방법이다."
      ],
      explanation:"여러 사람이 공유하는 놀이 규칙이나 이야기는 서로 모르는 사람도 참여하고 관계를 맺을 수 있게 한다."
    },
    {
      quote:"The rules give people a way to take part before they know one another well.",
      choices:[
        "공유된 규칙이 있으면 친분이 없어도 어떻게 참여할지 알 수 있어 관계를 맺기 쉬워진다.",
        "규칙을 미리 아는 사람들끼리만 어울리므로 새로운 친분이 생기기 어렵다.",
        "낯선 사람이 참여하려면 이미 친한 사람이 만든 별도 규칙부터 배워야 한다.",
        "같은 규칙을 배우는 데 시간이 걸리기 때문에 먼저 친분을 쌓아야 참여할 수 있다.",
        "처음 만난 사람끼리 즐기는 놀이에서는 규칙보다 서로의 배경지식이 더 중요하다."
      ],
      explanation:"공유된 규칙이 있으면 친분이 없어도 어떻게 참여할지 알 수 있어 관계를 맺기 쉬워진다."
    }
  ]]
]);

const inferencePatterns = [
  {
    pattern:/\b(?:even if|even when|although|even though|despite)\b/i,
    choices:[
      '앞에 나온 조건이나 어려움이 있어도, 함께 언급한 결과가 가능하다는 점을 보여 준다.',
      '앞에 나온 조건이 해결되어야만, 함께 언급한 결과가 가능하다는 점을 보여 준다.',
      '함께 언급한 결과가 앞에 나온 조건을 생기게 했다는 인과관계를 보여 준다.',
      '앞에 나온 조건에서만 그 결과가 나타나며, 다른 경우에는 적용하기 어렵다는 점을 보여 준다.',
      '앞에 나온 조건을 선택하는 일이 그 결과보다 중요하다는 판단을 보여 준다.'
    ],
    explanation:'양보 표현을 기준으로 앞뒤를 연결해 보세요. 문장은 조건이나 어려움이 있더라도 함께 제시한 가능성이 사라지지 않는다는 뜻이에요.'
  },
  {
    pattern:/\b(?:instead of|rather than)\b/i,
    choices:[
      '두 방식 중 글이 더 중요하게 보는 대안이나 기준에 주목하게 한다.',
      '두 방식의 차이보다 둘을 반드시 함께 적용해야 한다는 점을 강조한다.',
      '두 방식을 사용하는 순서를 먼저 정해야 같은 결과를 얻을 수 있다는 뜻이다.',
      '어느 방식을 선택하는가는 결과와 관계가 없다는 뜻이다.',
      '앞서 제시된 두 가지 방식 모두 지금 상황에서는 실천하기 어렵다는 뜻이다.'
    ],
    explanation:'instead of와 rather than은 대비되는 두 대상을 놓고, 어느 쪽에 주목하거나 어느 방법을 택해야 하는지 보여 줘요.'
  },
  {
    pattern:/,\s*(?:but|yet)\s+/i,
    choices:[
      '앞부분만 보면 놓치기 쉬운 다른 측면이 있으며, 뒤에 나온 사실도 고려해야 한다는 뜻이다.',
      '뒷부분은 앞부분에서 말한 사실의 직접적인 원인을 설명한다는 뜻이다.',
      '뒷부분은 앞부분과 같은 판단을 구체적인 사례로 반복한다는 뜻이다.',
      '두 사건 사이의 차이는 시간 순서뿐이며, 두 부분의 판단은 똑같다는 뜻이다.',
      '앞에 나온 사실의 적용 범위가 뒤에 나온 상황으로만 한정된다는 뜻이다.'
    ],
    explanation:'but이나 yet 뒤에서는 앞부분에서 생긴 예상과 다른 측면을 제시해요. 두 내용이 어떻게 다르게 읽히는지 살펴보세요.'
  },
  {
    pattern:/^If\b.+,\s*.+/i,
    choices:[
      '특정한 조건이 갖춰지면 그에 맞는 결과나 대응이 가능하다는 뜻이다.',
      '그 결과가 먼저 일어나면 문장 처음에 나온 조건이 생긴다는 뜻이다.',
      '문장 처음의 조건이 달라져도 그 결과는 똑같이 나타난다는 뜻이다.',
      '문장 처음의 조건이 이미 충족되었고, 그 결과도 발생했다는 뜻이다.',
      '문장 처음에 나온 조건과 그 결과는 서로 독립된 두 사례라는 뜻이다.'
    ],
    explanation:'if절의 조건과 주절의 결과를 구별하세요. 글은 조건이 충족될 때 어떤 일이 가능하거나 예상되는지를 보여 줘요.'
  },
  {
    pattern:/\bbecause\s+(?!of\b)/i,
    choices:[
      '문장 안의 한 사실은 다른 사실이나 반응이 나타나는 이유를 설명해 준다.',
      '설명된 반응이 먼저 일어나야 문장 속 원인이 만들어진다는 뜻이다.',
      '두 사실이 시간상 연달아 나타나지만 이유와 결과의 관계는 아니라는 뜻이다.',
      '앞서 제시한 사례의 결과가 다른 경우에도 무조건 같다는 뜻이다.',
      '두 사실 중 어느 하나만 선택해도 같은 결과가 난다는 뜻이다.'
    ],
    explanation:'because가 이끄는 부분은 나머지 내용이 나타나는 까닭이에요. 원인과 결과를 바꾸어 읽으면 의미가 달라져요.'
  },
  {
    pattern:/\b(?:for example|for instance)\b/i,
    choices:[
      '글에서 제시한 생각을 구체적인 경우에 적용하면 어떻게 나타나는지 보여 준다.',
      '앞에 제시한 생각에 맞지 않는 반례를 들어 주장을 뒤집는다.',
      '이 사례에서만 앞의 생각이 성립하고 다른 경우에는 적용되지 않음을 보여 준다.',
      '이 사례가 다른 모든 사례보다 자주 일어난다는 빈도를 비교한다.',
      '앞에 나온 주장과 별개의 문제를 새로 제기하고 그쪽으로 주제를 바꾼다.'
    ],
    explanation:'이 문장은 글의 생각을 구체적인 사례에 연결해요. 한 사례가 등장한다고 해서 글의 전체 적용 범위가 그 사례로 한정되지는 않아요.'
  },
  {
    pattern:/\b(?:more|less|fewer|better|worse|easier|harder)\b[^.!?]{0,50}\bthan\b/i,
    choices:[
      '어떤 기준에서 두 대상이나 상황이 차이를 보이는지 주목하게 한다.',
      '한 대상이 문장에 제시된 기준 이외의 모든 기준에서도 앞선다는 뜻이다.',
      '두 대상이 서로 달라 보이지만, 문장에 나온 기준에서는 차이가 없다는 뜻이다.',
      '뒤에 언급된 대상이 앞에 언급된 대상을 직접 변화시켰다는 뜻이다.',
      '두 상황 중 하나는 실제 사례이고 다른 하나는 사실과 무관한 예외라는 뜻이다.'
    ],
    explanation:'비교 표현은 문장에 나온 특정 기준에서의 차이를 말해요. 그 차이를 모든 속성이나 인과관계로 확대할 수는 없어요.'
  }
];

function topicText(sentence) {
  return sentence.trim()
    .replace(/^(?:이 |위 )?(?:글(?:에서는|에서|은)|지문(?:에서는|에서|은)|본문(?:에서는|에서|은)|구절(?:에서는|에서|은))\s+/,'')
    .replace(/^(?:필자|저자|글쓴이|작가|저술가)는\s+/,'')
    .replace(/^(?:그러나|하지만|따라서|결국|또한|예를 들어|예컨대)[,\s]+/,'');
}

function questionsFor(passage,key) {
  const authored = authoredReadingQuestions.get(key);
  if (authored) return authored;
  const rows = passage.sentences.map(([english,korean],index) => ({english,korean:topicText(korean),index}));
  const last = rows.length - 1;
  const stop = new Set(['the','this','that','with','from','they','their','these','what','when','which','will','about','them','more','have','there','also','some','then','were','into','each','than','could','would']);
  const rowTerms = rows.map(({english}) => new Set((english.toLowerCase().match(/[a-z]{4,}/g) || []).filter(word => !stop.has(word))));
  const overlap = (a,b) => [...rowTerms[a]].filter(term => rowTerms[b].has(term)).length;
  const relevance = index => rows.reduce((sum,row) => row.index === index ? sum : sum + overlap(row.index,index),0);
  const broadClaim = /^(?:(?:the passage|the author|the writer|the text)\s+(?:says|suggests|argues|concludes|claims|emphasizes|shows|explains|urges)|the point|the main|the idea|the lesson|overall|in short|in the end|what matters|the example shows|these examples show)\b/i;
  const ranked = rows.map(row => ({
    ...row,
    score:Math.min(8,relevance(row.index)) + (broadClaim.test(row.english) ? 9 : 0)
      + (row.index === last ? 5 : row.index === last - 1 ? 4 : row.index === 0 ? 1 : 0)
      - (/^(?:for example|for instance|imagine|think of|suppose|one day)\b/i.test(row.english) ? 7 : 0)
  })).sort((a,b) => b.score - a.score);
  const topic = ranked[0];
  const details = rows.filter(row => row.korean !== topic.korean && !broadClaim.test(row.english))
    .sort((a,b) => (overlap(b.index,topic.index) - overlap(a.index,topic.index))
      || (Math.abs(a.korean.length - topic.korean.length) - Math.abs(b.korean.length - topic.korean.length)));
  const options = [...new Set([...details,...ranked.filter(row => row.korean !== topic.korean)].map(row => row.korean))].slice(0,4);
  const topicQuestion = {
    choices:[topic.korean,...options],
    explanation:'이 선택지는 글의 중심 내용을 가장 넓게 담아요. 다른 선택지는 본문에서 그 내용을 설명하는 사례나 일부 내용에 해당해요.'
  };

  for (const rule of inferencePatterns) {
    const quote = rows.find(row => row.index > 0 && row.index !== topic.index && rule.pattern.test(row.english));
    if (quote) return [topicQuestion,{quote:quote.english,choices:rule.choices,explanation:rule.explanation}];
  }

  const quote = rows.filter(row => row.index > 0 && row.index < last && row.index !== topic.index)
    .sort((a,b) => overlap(b.index,topic.index) - overlap(a.index,topic.index))[0] || rows[0];
  return [topicQuestion,{
    quote:quote.english,
    choices:[
      '이 문장은 글의 중심 생각이 구체적인 상황에서 어떻게 나타나는지 이해하는 단서를 준다.',
      '이 문장은 글의 중심 생각이 성립하지 않는 예외를 제시해 그 생각을 반박한다.',
      '이 문장은 앞에 나온 설명의 정확한 수치나 빈도를 계산하여 비교한다.',
      '이 문장은 앞에 나온 상황이 우연이었으므로 다른 경우에는 적용할 수 없다고 결론짓는다.',
      '이 문장은 글쓴이의 생각을 잠시 유보하고 독자가 별개의 문제를 생각하게 한다.'
    ],
    explanation:'인용문을 글의 앞뒤와 함께 읽으면 중심 내용을 구체적으로 이해할 수 있어요. 인용한 문장의 상황이 글 전체와 어떻게 연결되는지 살펴보세요.'
  }];
}

const writingGrammar = [
  {
    name:'관계대명사 who', pattern:/\b(?:person|people|student|students|friend|friends|child|children|reader|readers|someone|anyone|worker|workers|parent|teacher|writer|artist|scientist)s?\s+who\b/i,
    prompt:'나는 동물을 돌보는 친구가 있다.', words:['a friend','animals','have','I','take care of'], answer:'I have a friend who takes care of animals.',
    check:'사람을 나타내는 a friend 뒤에 who를 쓰고, 단수 주어에 맞춰 takes로 바꾸었는지 확인하세요.'
  },
  {
    name:'관계대명사 that 또는 which', pattern:/\b(?:thing|things|book|books|way|ways|work|task|job|idea|ideas|word|words|story|stories|tool|tools|place|rule|rules|change|changes|device|form|forms|examples?|plants?|objects?|information|a machine|the machine|something)\s+(?:that|which)\b/i,
    prompt:'나는 시간을 절약해 주는 도구를 사용한다.', words:['a tool','I','save','time','use'], answer:'I use a tool that saves time.',
    check:'a tool 뒤의 that이나 which가 관계절의 주어예요. saves로 단수에 맞춰 쓰세요.'
  },
  {
    name:'수동태 be + 과거분사', pattern:/\b(?:be|am|is|are|was|were|been|being)\s+(?:cleaned|made|used|built|written|called|seen|given|found|checked|designed|shared|taken|shown|chosen|allowed|removed|accepted|created|taught|changed|sold|saved|cut|read|replaced|put|needed|sent|protected)\b/i,
    prompt:'그 교실은 매일 청소된다.', words:['clean','every day','the classroom'], answer:'The classroom is cleaned every day.',
    check:'동작을 받는 the classroom을 주어로 쓰고 is cleaned로 수동태를 만들었는지 확인하세요.'
  },
  {
    name:'전치사 뒤의 동명사', pattern:/\b(?:about|after|by|for|from|of|without|instead of|before|in)\s+[a-z]{2,}ing\b/i,
    prompt:'우리는 새 종이를 사는 대신 오래된 종이를 사용한다.', words:['buy','new paper','old paper','use','we'], answer:'We use old paper instead of buying new paper.',
    check:'instead of 뒤에는 buy를 동명사 buying으로 바꾸어 쓰세요.'
  },
  {
    name:'목적을 나타내는 to부정사', pattern:/\b(?:in order to|(?:use|uses|used|using|help|helps|share|shares|shared|need|needs|save|saves|saved|start|starts|started)\b[^,.!?;]{3,58}\bto)\s+[a-z]+/i,
    prompt:'나는 정보를 찾기 위해 도서관에 갔다.', words:['find','go','I','information','the library'], answer:'I went to the library to find information.',
    check:'목적은 to find로, 주절의 과거 동작은 went로 표현하세요.'
  },
  {
    name:'동사의 목적어로 쓰는 to부정사', pattern:/\b(?:want|wants|wanted|hope|hopes|decide|decides|decided|plan|plans|planned|try|tries|tried|learn|learns|learned|offer|offers|offered)\s+to\s+[a-z]+/i,
    prompt:'그 학생은 친구를 돕기로 했다.', words:['a friend','decide','help','the student'], answer:'The student decided to help a friend.',
    check:'과거형 decided 뒤에 to help를 붙이세요.'
  },
  {
    name:'의무를 나타내는 have to', pattern:/\b(?:have|has|had)\s+to\s+[a-z]+/i,
    prompt:'그 학생은 수업이 끝난 뒤 교실을 청소해야 한다.', words:['after class','clean','the classroom','the student'], answer:'The student has to clean the classroom after class.',
    check:'the student가 단수이므로 has to를 쓰고, 그 뒤에는 동사원형 clean을 쓰세요.'
  },
  {
    name:'조건을 나타내는 if절', pattern:/(?:^|[,;]\s*|\s)(?:if)\s+(?:a|an|the|we|you|they|it|people|someone|students|that|this)\b/i,
    prompt:'우리가 자료를 공유하면 모두가 더 쉽게 배울 수 있다.', words:['can','easily','everyone','learn','more','share','the materials','we'], answer:'If we share the materials, everyone can learn more easily.',
    check:'조건을 if절에 넣고, can 뒤에는 동사원형 learn을 쓰세요.'
  },
  {
    name:'시간을 나타내는 when·before·after절', pattern:/\b(?:when|before|after|once|whenever|while)\s+(?:a|the|i|you|he|she|we|they|it|people|someone|students)\b/i,
    prompt:'나는 집에 오면 숙제를 시작한다.', words:['come home','I','my homework','start'], answer:'When I come home, I start my homework.',
    check:'when절로 시간을 나타내고, 주절에 I start my homework를 쓰세요.'
  },
  {
    name:'비교급 + than', pattern:/\b(?:more|less|fewer|better|worse|easier|harder|larger|smaller|longer|shorter|faster|slower)\b[^,.!?;]{0,36}\bthan\b/i,
    prompt:'이 책은 저 책보다 더 흥미롭다.', words:['be','interesting','that book','this book'], answer:'This book is more interesting than that book.',
    check:'interesting 앞에 more를, 비교 대상 앞에 than을 쓰세요.'
  },
  {
    name:'양보를 나타내는 although·even though', pattern:/\b(?:although|even though|though|even if)\b/i,
    prompt:'일이 어려워도 우리는 계속할 것이다.', words:['be','continue','difficult','the work','we','will'], answer:'Although the work is difficult, we will continue.',
    check:'양보하는 내용을 although절로, 실제로 하려는 일을 주절로 쓰세요.'
  },
  {
    name:'이유를 나타내는 because절', pattern:/\bbecause\s+(?!of\b)[a-z]+/i,
    prompt:'비가 왔기 때문에 우리는 집에 머물렀다.', words:['it','rain','stay home','we'], answer:'We stayed home because it rained.',
    check:'because 뒤에 주어 it과 과거형 rained를 갖춘 절을 쓰세요.'
  },
  {
    name:'의문사가 이끄는 간접의문문', pattern:/\b(?:know|knows|knew|learn|learns|understand|understands|see|ask|asks|asked|notice|notices|decide|decides|wonder|wonders|show|shows|explain|explains)\b[^,.!?;]{0,18}\b(?:how|why|what|when|where|whether|which)\s+(?:the|a|it|he|she|i|we|you|they|people|a student)\b/i,
    prompt:'나는 그 기계가 어떻게 작동하는지 모른다.', words:['do','how','I','know','not','the machine','work'], answer:'I do not know how the machine works.',
    check:'how 뒤에서는 주어 the machine이 동사 works보다 먼저 옵니다.'
  },
  {
    name:'현재완료 have·has + 과거분사', pattern:/\b(?:have|has)\s+(?:(?:already|just|never|often|recently|long)\s+)?(?:been|changed|made|seen|found|learned|learnt|used|finished|done|become|given|shown|taken|heard|changed|grown|improved|developed)\b/i,
    prompt:'그 마을은 지난 10년 동안 많이 변했다.', words:['a lot','change','over the last ten years','the town'], answer:'The town has changed a lot over the last ten years.',
    check:'단수 주어 뒤에 has changed를 써서 지금까지 이어진 변화를 표현하세요.'
  },
  {
    name:'동명사를 문장의 주어로 쓰기', pattern:/^(?:Learning|Reading|Watching|Thinking|Knowing|Writing|Making|Doing|Living|Looking|Trying|Working|Using|Sharing|Listening|Being|Taking|Understanding|Choosing|Seeing|Finding|Moving|Giving|Spending|Walking|Studying|Playing|Practicing|Accepting)\s+[^,]+/i,
    prompt:'날마다 책을 읽는 것은 우리에게 도움이 된다.', words:['every day','help','read books','us'], answer:'Reading books every day helps us.',
    check:'Reading books every day 전체가 하나의 주어이므로 helps를 쓰세요.'
  },
  {
    name:'조동사 can 또는 could + 동사원형', pattern:/\b(?:can|could)\s+(?:(?:also|still|sometimes|often|even|not)\s+)?[a-z]+/i,
    prompt:'작은 변화가 큰 차이를 만들 수 있다.', words:['a big difference','a small change','make'], answer:'A small change can make a big difference.',
    check:'can 뒤에는 makes가 아니라 동사원형 make를 쓰세요.'
  },
  {
    name:'that절을 목적어로 쓰기', pattern:/\b(?:think|thinks|thought|say|says|said|believe|believes|believed|notice|notices|show|shows|suggest|suggests|find|finds|found|learn|learns|learned|see|sees|saw|know|knows)\s+that\s+[a-z]+/i,
    prompt:'나는 작은 변화가 중요하다고 생각한다.', words:['be','I','important','small changes','think'], answer:'I think that small changes are important.',
    check:'that 다음에 주어 small changes와 동사 are를 써서 한 절을 만드세요.'
  },
  {
    name:'등위접속사 but으로 두 생각 연결하기', pattern:/,\s+but\s+[a-z]+/i,
    prompt:'그 계획은 간단하지만 많은 사람에게 도움이 될 수 있다.', words:['be','can','help','it','many people','simple','the plan'], answer:'The plan is simple, but it can help many people.',
    check:'but 양쪽에 주어와 동사를 갖춘 두 절을 쓰세요.'
  },
  {
    name:'There is·are로 존재 표현하기', pattern:/\bthere\s+(?:is|are|was|were)\b/i,
    prompt:'이 문제를 해결하는 방법은 여러 가지가 있다.', words:['several ways','solve','this problem'], answer:'There are several ways to solve this problem.',
    check:'several ways가 복수이므로 There are를 쓰세요.'
  },
  {
    name:'be동사 뒤의 형용사', pattern:/\b(?:am|is|are|was|were|be)\s+(?:(?:very|quite|often|still|not)\s+)?(?:important|helpful|useful|different|difficult|easy|hard|simple|clear|ready|possible|necessary|special|better|similar|common|close|open|safe|strong|happy|good|bad|small)\b/i,
    prompt:'이 정보는 학생들에게 유용하다.', words:['be','students','this information','useful'], answer:'This information is useful to students.',
    check:'단수로 취급하는 information 뒤에 is를 쓰고 형용사 useful을 연결하세요.'
  },
  {
    name:'부정문 do·does·did + not', pattern:/\b(?:do not|does not|did not|don't|doesn't|didn't)\b/i,
    prompt:'그 어린이는 모든 답을 알지는 못한다.', words:['all the answers','know','the child'], answer:'The child does not know all the answers.',
    check:'단수 주어 뒤에 does not을 쓰고 know는 동사원형으로 두세요.'
  },
  {
    name:'시간을 더하는 전치사구', pattern:/\b(?:at night|in the morning|after school|in the past|over time|at first|for a long time|during [a-z ]+)\b/i,
    prompt:'그 학생은 방과 후에 책을 읽는다.', words:['a book','after school','read','the student'], answer:'The student reads a book after school.',
    check:'단수 주어에 reads를 쓰고 after school로 시간을 덧붙이세요.'
  },
  {
    name:'and로 두 동작 연결하기', pattern:/\band\s+(?:then\s+)?(?:make|makes|move|moves|help|helps|save|saves|follow|follows|return|returns|share|shares|build|builds|learn|learns|use|uses|give|gives|take|takes|form|forms|protect|protects|read|reads|write|writes|pull|pulls|push|pushes)\b/i,
    prompt:'그 학생은 질문을 읽고 답을 쓴다.', words:['a question','an answer','read','the student','write'], answer:'The student reads a question and writes an answer.',
    check:'같은 단수 주어에 reads와 writes를 모두 맞추고 and로 연결하세요.'
  }
];

function writingFor(passage) {
  const seen = new Set();
  return writingGrammar.flatMap(rule => {
    const index = passage.sentences.findIndex(([sentence]) => rule.pattern.test(sentence));
    const family = rule.name.startsWith('관계대명사') ? '관계대명사' : rule.name;
    if (index < 0 || seen.has(family)) return [];
    seen.add(family);
    return [{...rule,quote:passage.sentences[index][0],sentenceNumber:index + 1}];
  }).slice(0,3);
}

function renderQuiz(passage,key) {
  const form = byId('quiz');
  form.previousElementSibling.textContent = '객관식 2문제 · 5지선다';
  const questions = questionsFor(passage,key);
  const indexInLibrary = Math.max(0,passages.indexOf(key));
  const questionLabels = [
    '1. 이 글의 주제로 가장 알맞은 것은?',
    '2. 다음 문장이 글에서 전달하는 의미로 가장 알맞은 것은?'
  ];
  const prompts = questions.map(({quote,choices},index) => {
    const field = element('fieldset','question');
    field.append(element('legend','',questionLabels[index]));
    if (quote) {
      const reference = element('blockquote','hint',quote);
      reference.lang = 'en';
      field.append(reference);
    }
    const correctPosition = (indexInLibrary + index * 2) % choices.length;
    const order = choices.map((_,offset) => (offset - correctPosition + choices.length) % choices.length);
    order.forEach((choice,offset) => {
      const label = element('label','choice');
      const input = element('input');
      input.type = 'radio';
      input.name = 'answer-' + index;
      input.value = String(choice);
      input.required = true;
      label.append(input,element('span','',String(offset + 1) + '. ' + choices[choice]));
      field.append(label);
    });
    return field;
  });
  const submit = element('button','primary','객관식 채점');
  const result = element('div','result');
  result.setAttribute('aria-live','polite');
  replace(form,...prompts,submit,result);
  form.onsubmit = event => {
    event.preventDefault();
    const answers = new FormData(form);
    if (questions.some((_,index) => !answers.has('answer-' + index))) return;
    const correct = questions.map((_,index) => answers.get('answer-' + index) === '0');
    const entry = record(key);
    (entry.comprehension ||= []).push({correct,at:new Date().toISOString()});
    updateRecord(key,entry);
    const retry = element('button','','다시 풀기');
    retry.type = 'button';
    retry.onclick = () => {
      renderQuiz(passage,key);
      form.querySelector('input').focus();
    };
    const feedback = questions.flatMap(({choices,explanation},index) => [
      element('p','',String(index + 1) + '번 ' + (correct[index] ? '정답' : '오답 · 정답 ' + choices[0])),
      element('p','hint',explanation)
    ]);
    replace(result,element('strong','',formatScore({correct})),...feedback,retry);
    prompts.forEach(field => { field.disabled = true; });
    submit.disabled = true;
  };
}

function renderWritten(passage,key) {
  const entries = writingFor(passage);
  replace(byId('written'),element('h2','','주관식 3문제 · 영작'),...entries.map((task,index) => {
    const {name,prompt,words,answer,check,quote,sentenceNumber} = task;
    const number = index + 3;
    const wrapper = element('div','question written-question');
    const id = 'written-answer-' + number;
    const label = element('label','',number + '. ' + prompt);
    label.htmlFor = id;
    const grammar = element('p','hint','사용할 문법 · ' + name);
    const reference = element('blockquote','hint',quote);
    reference.lang = 'en';
    const wordBank = element('p','hint','쓸 단어 · ' + [...words].sort((a,b) => a.localeCompare(b,'en')).join(' · '));
    wordBank.id = id + '-words';
    const input = element('textarea');
    input.id = id;
    input.rows = 2;
    input.lang = 'en';
    input.setAttribute('aria-describedby',wordBank.id);
    input.value = record(key).writing?.[name] || '';
    input.onchange = () => {
      const current = record(key);
      const drafts = current.writing ||= {};
      if (input.value.trim()) drafts[name] = input.value.trim();
      else delete drafts[name];
      updateRecord(key,current);
    };
    const model = element('p','',answer);
    model.lang = 'en';
    wrapper.append(label,grammar,details('본문 ' + sentenceNumber + '번째 문장 보기',reference),
      wordBank,input,details('예시 답안과 확인 기준',model,element('p','hint',check)));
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
  const total = attempt.correct.length;
  return Math.round(100 * count / total) + '점 (' + count + '/' + total + ')';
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
    const attempts = entry.comprehension?.length ? entry.comprehension : entry.attempts;
    const current = attempts[attempts.length - 1];
    total += count;
    finished += entry.done.length;
    seconds += entry.seconds;
    if (entry.comprehension?.length) latest.push(current);
    if (entry.done.length || entry.seconds || current) {
      const row = element('tr');
      row.append(element('th','',passageLabels.get(group.id + '/' + number)),
        ...[entry.done.length + '/' + count,formatTime(entry.seconds),formatScore(attempts[0]),formatScore(current),
          String(attempts.length)].map(value => element('td','',value)));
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

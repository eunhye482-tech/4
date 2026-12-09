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
  ]],
  ['2023-2-03/34',[
    {
      choices:[
        "환경이 혹독한지는 인간의 느낌이 아니라 그 환경에 사는 생물의 특성과 실제 반응으로 판단해야 한다.",
        "같은 환경에 사는 생물은 온도나 염분의 변화를 비슷하게 견딘다.",
        "생물의 생존 조건을 비교할 때는 온도보다 염분이 더 중요한 기준이다.",
        "사람이 살기 힘든 곳에서도 몸 안에 물을 저장하는 생물은 모두 적응할 수 있다.",
        "환경을 쉽게 설명하려면 과학적 측정값보다 사람이 직관적으로 느낀 정도를 중심으로 써야 한다."
      ],
      explanation:"환경이 혹독한지는 인간의 느낌이 아니라 그 환경에 사는 생물의 특성과 실제 반응으로 판단해야 한다."
    },
    {
      quote:"The words people use to describe their own feelings can hide what is normal for other living things.",
      choices:[
        "사람에게 불편한 조건이 다른 생물에게도 불리하다고 보면 그 생물에게 정상적인 환경을 놓칠 수 있다.",
        "사람이 받은 느낌을 설명할 수 없어서 환경을 연구할 때는 인간의 몸을 관찰할 필요가 없다.",
        "사람의 온도 감각이 다른 생물의 것보다 예민하므로 생물도 같은 조건을 더 약하게 느낀다.",
        "생물에 따른 차이는 염분이 매우 높은 호수에서만 문제가 된다.",
        "생물이 어떤 환경에서 살아남았다는 사실로 그 환경을 모든 생물에게 적합하다고 판단할 수 있다."
      ],
      explanation:"사람에게 불편한 조건이 다른 생물에게도 불리하다고 보면 그 생물에게 정상적인 환경을 놓칠 수 있다."
    }
  ]],
  ['2023-2-03/35',[
    {
      choices:[
        "실제 도로에서 안전하게 판단하려면 교통 규칙과 함께 다른 운전자들의 행동과 상황도 고려해야 한다.",
        "좁은 도로에서는 운전자끼리 서로 양보하기보다 차선을 엄격하게 지켜야 안전하다.",
        "운전 프로그램의 핵심은 차종별 교통 규칙을 가능한 한 많이 외우는 데 있다.",
        "인간 운전자의 판단을 모방하려면 앞차의 이동 속도를 정확히 측정하는 것으로 충분하다.",
        "장애물이 있을 때 차량이 얼마나 빠르게 지나가는지가 교통 시스템의 안전성을 결정한다."
      ],
      explanation:"실제 도로에서 안전하게 판단하려면 교통 규칙과 함께 다른 운전자들의 행동과 상황도 고려해야 한다."
    },
    {
      quote:"A program that expects everyone to act exactly as the rules predict may have trouble choosing what to do next.",
      choices:[
        "정해진 규칙대로만 움직인다고 가정하면 현장에서 나타나는 예외나 양보의 신호에 대응하기 어렵다.",
        "교통 규칙을 예측한 프로그램은 트럭의 크기만 정확히 알면 모든 예외에 대처할 수 있다.",
        "규칙에 어긋난 행동은 인간 운전자도 이해할 수 없으므로 신호가 바뀔 때까지 기다려야 한다.",
        "서로 양보하는 행동이 안전 판단을 방해하므로 모든 차가 동일한 방식으로 움직여야 한다.",
        "프로그램이 실제 행동을 관찰할수록 차선이나 통행 규칙을 넣을 필요가 줄어든다."
      ],
      explanation:"정해진 규칙대로만 움직인다고 가정하면 현장에서 나타나는 예외나 양보의 신호에 대응하기 어렵다."
    }
  ]],
  ['2023-2-03/36',[
    {
      choices:[
        "습관을 바꾸려면 의지만 다지기보다 습관이 시작되는 상황을 찾아 반복할 수 있는 대안을 마련해야 한다.",
        "숙제가 어려울수록 먼저 오래 집중하는 연습을 하고 휴식은 줄여야 한다.",
        "공부 중 휴대폰 사용을 줄이려면 매일 공부가 끝날 때 사용 횟수를 기록하는 것이 가장 중요하다.",
        "습관의 원인이 무엇인지 알아보기보다는 문제가 생길 때마다 다른 방법을 시도해야 한다.",
        "바꾸기 어려운 행동에는 처음부터 크게 노력해야 하며 작은 변화는 도움이 되지 않는다."
      ],
      explanation:"습관을 바꾸려면 의지만 다지기보다 습관이 시작되는 상황을 찾아 반복할 수 있는 대안을 마련해야 한다."
    },
    {
      quote:"Calling it a battle can make a person expect one big effort to settle the matter.",
      choices:[
        "습관 바꾸기를 싸움에 비유하면, 반복해서 조정할 일도 한 번의 큰 결심으로 끝낼 수 있다고 여기기 쉽다.",
        "습관이 생긴 뒤에는 스스로에게 엄격해져야 하므로 큰 결심을 반복하는 편이 좋다는 뜻이다.",
        "공부 습관은 외부의 방해 때문에만 생기므로 의지는 어떤 역할도 하지 않는다는 뜻이다.",
        "휴대폰을 보지 않겠다고 약속하는 일은 숙제가 쉬운 날에만 실천할 수 있다는 뜻이다.",
        "습관 바꾸기에 드는 노력은 꾸준히 확인할수록 커지므로 한 번에 시작해야 한다는 뜻이다."
      ],
      explanation:"습관 바꾸기를 싸움에 비유하면, 반복해서 조정할 일도 한 번의 큰 결심으로 끝낼 수 있다고 여기기 쉽다."
    }
  ]],
  ['2023-2-03/37',[
    {
      choices:[
        "이성은 목표를 이루는 방법을 고르는 데 쓰이고, 어떤 목표를 중요하게 여길지는 감정과 가치의 영향을 받는다.",
        "시리얼을 고를 때 성분표를 비교하면 모든 사람이 같은 결론을 내린다.",
        "사소한 선택은 감정의 영역이므로 그 선택에 논리적인 판단을 적용하기 어렵다.",
        "건강을 중요하게 여기면 맛이나 가족과의 시간은 음식 선택에서 고려할 필요가 없다.",
        "같은 정보를 읽고도 결정을 다르게 하는 사람은 성분표를 제대로 이해하지 못한 것이다."
      ],
      explanation:"이성은 목표를 이루는 방법을 고르는 데 쓰이고, 어떤 목표를 중요하게 여길지는 감정과 가치의 영향을 받는다."
    },
    {
      quote:"The facts on the boxes stay the same, but the person is weighing a different goal.",
      choices:[
        "사실이 같아도 건강이나 가족과 함께하는 시간 중 어디에 무게를 두느냐에 따라 선택이 달라진다.",
        "제품에 표시된 수치는 목표가 달라질 때 그 자체로 달라지므로 다시 측정해야 한다.",
        "어떤 목표를 가졌든 충분히 생각하면 같은 제품이 가장 좋은 선택이 된다.",
        "처음 선택을 바꾸려면 목표를 그대로 둔 채 더 많은 제품 정보를 찾기만 하면 된다.",
        "가족과 아침을 먹으려는 사람은 성분표의 정보를 전혀 활용할 수 없다."
      ],
      explanation:"사실이 같아도 건강이나 가족과 함께하는 시간 중 어디에 무게를 두느냐에 따라 선택이 달라진다."
    }
  ]],
  ['2023-2-03/38',[
    {
      choices:[
        "물고기의 짧은 전기 신호는 가까운 이웃에게 메시지를 보내면서 먼 곳의 신호와 간섭하는 일을 줄일 수 있다.",
        "전기 기관과 일반 근육은 같은 세기로 신호를 내므로 물고기는 둘을 번갈아 사용한다.",
        "물고기들이 서로 가까이 살수록 더 강하고 멀리 가는 신호를 보내는 것이 유리하다.",
        "전기 신호의 모양이 바뀌면 신호를 감지할 수 있는 거리가 반드시 늘어난다.",
        "물고기는 다른 집단의 메시지를 확인하려고 짧은 전기 신호를 사용한다."
      ],
      explanation:"물고기의 짧은 전기 신호는 가까운 이웃에게 메시지를 보내면서 먼 곳의 신호와 간섭하는 일을 줄일 수 있다."
    },
    {
      quote:"The signal reaches only about one or two meters.",
      choices:[
        "신호의 거리가 짧아 여러 무리가 가깝게 살아도 서로의 대화를 덜 방해할 수 있다.",
        "신호의 거리가 짧기에 물고기 한 마리가 여러 집단에 같은 소식을 전하기 더 쉽다.",
        "먼 물고기의 신호를 받을 수 없기 때문에 가까운 개체끼리도 메시지를 주고받기 어렵다.",
        "신호가 짧은 물고기는 다른 무리가 신호를 전부 멈출 때까지 기다려야 한다.",
        "신호가 닿는 거리가 짧다는 사실에서 전기 기관의 세포가 덜 협력한다는 결론을 얻는다."
      ],
      explanation:"신호의 거리가 짧아 여러 무리가 가깝게 살아도 서로의 대화를 덜 방해할 수 있다."
    }
  ]],
  ['2023-2-03/39',[
    {
      choices:[
        "새 질문을 발견하는 일과 기존 방법을 개선하는 일은 서로 다른 창의성이며, 논문 편수만으로 그 가치를 비교하기 어렵다.",
        "복잡한 연구 질문을 고르는 것보다 이미 있는 절차를 바꾸는 것이 언제나 더 창의적이다.",
        "성과가 빨리 나타나는 연구자가 새 연구 질문도 더 잘 찾아낸다.",
        "논문 편수가 같다면 연구 분야가 달라도 성과의 의미가 같다.",
        "같은 분야의 연구자들은 대부분 질문을 고르는 일과 방법을 만드는 일을 같은 비중으로 한다."
      ],
      explanation:"새 질문을 발견하는 일과 기존 방법을 개선하는 일은 서로 다른 창의성이며, 논문 편수만으로 그 가치를 비교하기 어렵다."
    },
    {
      quote:"Both researchers have good ideas, but their work may look different if we count how many papers they publish each year.",
      choices:[
        "오래 걸리는 질문을 고른 연구와 곧바로 활용되는 방법을 만든 연구는 논문 수가 달라도 모두 가치가 있을 수 있다.",
        "논문을 일찍 낸 연구는 새로운 질문을 던진 연구보다 연구 과정이 간단했다는 뜻이다.",
        "연구자가 비슷한 시기에 논문을 내면 두 사람의 창의적인 방식도 같다는 뜻이다.",
        "논문 편수가 적은 연구자는 방법을 개선하는 연구로 바꿔야 좋은 성과를 낸다는 뜻이다.",
        "성과를 제대로 비교하려면 논문 수 대신 각 연구에 걸린 시간만 세면 된다는 뜻이다."
      ],
      explanation:"오래 걸리는 질문을 고른 연구와 곧바로 활용되는 방법을 만든 연구는 논문 수가 달라도 모두 가치가 있을 수 있다."
    }
  ]],
  ['2023-2-03/40',[
    {
      choices:[
        "중력과 몸의 앞뒤 방향은 단서를 주지만 좌우에는 뚜렷한 자연 단서가 적어 구별이 더 어려울 수 있다.",
        "아이들이 먼저 위와 아래를 가리키는 이유는 글자를 읽는 경험이 많기 때문이다.",
        "동물에게는 앞으로 가는 것보다 왼쪽과 오른쪽을 빨리 구별하는 것이 생존에 더 중요하다.",
        "어느 방향이든 구별하는 속도는 사진에 글씨가 있는지만으로 결정된다.",
        "바깥 풍경에서 위와 아래를 구별하는 것보다 좌우를 구별하는 데 더 많은 자연 단서가 있다."
      ],
      explanation:"중력과 몸의 앞뒤 방향은 단서를 주지만 좌우에는 뚜렷한 자연 단서가 적어 구별이 더 어려울 수 있다."
    },
    {
      quote:"If you flip a photo of a forest, the trees may still look normal.",
      choices:[
        "숲의 모습만으로는 본래의 좌우를 알려 주는 단서가 적어, 좌우를 바꾼 장면도 자연스럽게 보일 수 있다.",
        "사진을 좌우로 바꾸면 사람은 사진 속 중력의 방향을 새롭게 느끼게 된다.",
        "자연 사진은 위아래를 뒤집어도 나무의 방향이 같으므로 변화가 거의 느껴지지 않는다.",
        "사진에 동물이 나타나면 어느 쪽에서 보든 원래 좌우를 확실히 알아낼 수 있다.",
        "숲의 색과 밝기는 좌우 반전 여부를 글씨보다 더 잘 알려 주는 단서다."
      ],
      explanation:"숲의 모습만으로는 본래의 좌우를 알려 주는 단서가 적어, 좌우를 바꾼 장면도 자연스럽게 보일 수 있다."
    }
  ]],
  ['2023-2-06/20',[
    {
      choices:[
        "새 기술은 편리함을 주는 동시에 예상하지 못한 비용을 만들 수 있으므로 이익과 위험을 함께 평가해야 한다.",
        "새 농기계의 가치는 물을 얼마나 절약하느냐만으로 평가할 수 있다.",
        "새 기술이 사람의 일자리를 바꾸면 기존 방식으로 돌아가는 것이 가장 안전하다.",
        "기술 도입의 성패는 새 장비로 생기는 일자리 수가 줄어드는지에 달려 있다.",
        "위험을 완전히 알 수 있을 때까지 기술을 적용하지 않는 것이 글의 주된 제안이다."
      ],
      explanation:"새 기술은 편리함을 주는 동시에 예상하지 못한 비용을 만들 수 있으므로 이익과 위험을 함께 평가해야 한다."
    },
    {
      quote:"A tool can have real benefits and still need rules for safety.",
      choices:[
        "도구가 실제로 유용하더라도 누가 어떤 피해를 입을 수 있는지 살피고 안전하게 사용하도록 관리할 필요가 있다.",
        "안전 규칙을 추가해야 하는 도구에는 실질적인 장점이 없다는 뜻이다.",
        "새 도구의 이익이 한번 확인되면 그 도구에서 생긴 다른 문제는 고려할 필요가 없다.",
        "새 도구가 해결하는 문제와 새로 만드는 문제는 같은 종류라는 뜻이다.",
        "위험이 있는 도구는 사용 후에 문제를 관찰해도 안전성을 개선할 수 없다는 뜻이다."
      ],
      explanation:"도구가 실제로 유용하더라도 누가 어떤 피해를 입을 수 있는지 살피고 안전하게 사용하도록 관리할 필요가 있다."
    }
  ]],
  ['2023-2-06/21',[
    {
      choices:[
        "지역의 재료를 살피고 조리하고 나누는 음식 문화는 음식에 지역 이름을 붙이는 것만으로 이어지지 않는다.",
        "음식의 지역성을 판단하는 가장 확실한 방법은 음식 이름에 지명이 포함됐는지 살피는 것이다.",
        "지역 음식을 보존하려면 맛과 영양이 안정적인 수입 재료를 사용하는 편이 좋다.",
        "새로운 식단 지침을 따르면 지역의 식재료와 조리 습관을 별도로 배울 필요가 없다.",
        "가정식 조리법의 가치는 오래된 조리 절차를 한 글자도 바꾸지 않고 지키는 데 있다."
      ],
      explanation:"지역의 재료를 살피고 조리하고 나누는 음식 문화는 음식에 지역 이름을 붙이는 것만으로 이어지지 않는다."
    },
    {
      quote:"One home recipe can mean more than a name on a menu.",
      choices:[
        "가정의 조리법은 어떤 재료가 지역에서 언제 나고 그것을 어떻게 먹고 나누는지 전해 주는 생활 지식이다.",
        "가정식에 지역 지명을 붙이면 사용한 재료가 실제로 어디서 났는지는 중요하지 않다.",
        "한 가지 가정식이 유명해지면 그 요리법이 식단 지침을 완전히 대체한다는 뜻이다.",
        "가정식과 식당 음식의 가치는 주로 요리 이름의 길이와 복잡성에서 갈린다는 뜻이다.",
        "멀리서 온 재료로 만든 요리는 가정에서 먹더라도 언제나 지역 음식이 될 수 없다는 뜻이다."
      ],
      explanation:"가정의 조리법은 어떤 재료가 지역에서 언제 나고 그것을 어떻게 먹고 나누는지 전해 주는 생활 지식이다."
    }
  ]],
  ['2023-2-06/22',[
    {
      choices:[
        "반복 업무를 기계가 맡더라도 사람의 감정을 알아차리고 관계에 맞게 대응하는 능력은 여전히 중요하다.",
        "고객의 불만을 줄이려면 상담원이 기록을 자동화 시스템보다 더 빨리 찾아야 한다.",
        "자동화하기 쉬운 업무에 사람의 시간을 집중하면 고객과의 관계가 더 좋아진다.",
        "고객 문의에서 감정을 살피는 일은 배송 정보가 누락된 경우에만 필요하다.",
        "감정이 복잡한 경우에도 기록이 정확하면 모든 고객에게 같은 설명을 제공해도 된다."
      ],
      explanation:"반복 업무를 기계가 맡더라도 사람의 감정을 알아차리고 관계에 맞게 대응하는 능력은 여전히 중요하다."
    },
    {
      quote:"The right answer may depend on what you need as well as on what the record says.",
      choices:[
        "같은 배송 기록을 보더라도 고객이 단순히 도착 시간을 알고 싶은지 걱정을 해결하고 싶은지에 따라 답변 방식이 달라질 수 있다.",
        "배송 기록이 있다면 고객에게 필요한 정보와 감정은 따로 알아볼 필요가 없다는 뜻이다.",
        "고객에 따라 기록의 사실 자체를 바꾸어 답하는 것이 중요하다는 뜻이다.",
        "기계가 일상적으로 처리하는 문의에는 고객이 어떤 답을 원하는지 파악할 방법이 없다는 뜻이다.",
        "고객의 감정만 알면 배송 기록을 확인하지 않고도 문제를 해결할 수 있다는 뜻이다."
      ],
      explanation:"같은 배송 기록을 보더라도 고객이 단순히 도착 시간을 알고 싶은지 걱정을 해결하고 싶은지에 따라 답변 방식이 달라질 수 있다."
    }
  ]],
  ['2023-2-06/23',[
    {
      choices:[
        "서로 다른 과목에서 공통으로 쓰는 사고방식을 드러내면 학생들이 한 과목에서 배운 내용을 다른 과목에 적용할 수 있다.",
        "학생들이 과목 사이의 차이를 이해하려면 모든 수업에서 비슷한 교재를 사용해야 한다.",
        "글쓰기와 그림 그리기를 함께 가르치려면 두 과목의 활동을 같은 순서로 진행해야 한다.",
        "여러 교과 중 한 과목을 먼저 깊이 가르치는 것이 다른 과목을 연결하는 출발점이다.",
        "수업 과제에서 세부 내용을 되도록 많이 보존하는 것이 여러 교과의 공통 목표다."
      ],
      explanation:"서로 다른 과목에서 공통으로 쓰는 사고방식을 드러내면 학생들이 한 과목에서 배운 내용을 다른 과목에 적용할 수 있다."
    },
    {
      quote:"The passage asks teachers to show students the trunk they share.",
      choices:[
        "여기서 나무의 줄기는 글을 요약하거나 그림을 단순화할 때처럼 서로 다른 과목이 공유하는 사고방식을 가리킨다.",
        "나무의 줄기는 다른 모든 교과의 바탕이 되는 하나의 필수 교과를 가리킨다.",
        "나무의 줄기는 학생들이 수업마다 따라야 할 동일한 평가 기준을 가리킨다.",
        "나무의 줄기는 여러 과목을 하나로 통합해 교과별 차이를 없애는 일을 뜻한다.",
        "나무의 줄기는 학생마다 가장 잘하거나 좋아하는 과목을 찾는 일을 뜻한다."
      ],
      explanation:"여기서 나무의 줄기는 글을 요약하거나 그림을 단순화할 때처럼 서로 다른 과목이 공유하는 사고방식을 가리킨다."
    }
  ]],
  ['2023-2-06/24',[
    {
      choices:[
        "새 표현이 생기고 익숙한 규범이 바뀌는 것은 언어가 새로운 경험과 필요에 맞춰 계속 쓰이는 과정이다.",
        "한 세대의 말이 다음 세대까지 남으려면 사전이 새 어휘를 먼저 만들어 내야 한다.",
        "옛 영어를 이해하기 어려운 주된 이유는 오늘날 화자들이 철자 규칙을 잘 모르기 때문이다.",
        "올바른 표현을 지키려면 새 경험도 이미 존재하는 단어로만 표현해야 한다.",
        "새 단어가 언어를 바꾸더라도 철자와 구두점은 시대에 따라 바뀌지 않는다."
      ],
      explanation:"새 표현이 생기고 익숙한 규범이 바뀌는 것은 언어가 새로운 경험과 필요에 맞춰 계속 쓰이는 과정이다."
    },
    {
      quote:"A form that looks wrong to one generation may become ordinary to another.",
      choices:[
        "표현이 적절한지를 판단하는 관습도 바뀌므로 지금 낯선 표현이 다음 세대에는 흔한 표현이 될 수 있다.",
        "한 세대가 틀렸다고 판단한 말은 다음 세대에서 더 널리 거부될 수 있다는 뜻이다.",
        "새 표현이 받아들여지려면 먼저 이전 세대의 모든 사람이 그 표현을 사용해야 한다.",
        "두 세대가 다른 어휘를 쓰는 경우 사전이 두 집단의 차이를 만들어 냈다는 뜻이다.",
        "세대가 달라지면 예전 글을 읽는 데 필요한 모든 규칙이 사라진다는 뜻이다."
      ],
      explanation:"표현이 적절한지를 판단하는 관습도 바뀌므로 지금 낯선 표현이 다음 세대에는 흔한 표현이 될 수 있다."
    }
  ]],
  ['2023-2-06/29',[
    {
      choices:[
        "설문은 사람이 직접 아는 정보를 얻는 데 유용하지만 기억 오류와 좋아 보이고 싶은 마음이 답에 영향을 줄 수 있다.",
        "설문을 믿으려면 참가자에게 최근의 일만 물어보고 개인 경험에 대해서는 묻지 않아야 한다.",
        "사람들이 설문에서 사실과 다른 답을 하는 이유는 대부분 기억이 정확하지 않기 때문이다.",
        "참여 기록을 확인할 수 없는 질문은 설문으로 어떤 정보도 얻을 수 없다.",
        "연구자가 참가자에게 기대하는 대답을 알려 주면 실제 행동을 더 정확하게 알 수 있다."
      ],
      explanation:"설문은 사람이 직접 아는 정보를 얻는 데 유용하지만 기억 오류와 좋아 보이고 싶은 마음이 답에 영향을 줄 수 있다."
    },
    {
      quote:"A survey reply can be useful without being a perfect record.",
      choices:[
        "설문이 유익하더라도 답이 실제 행동을 정확히 옮겼다고 가정할 수는 없어서 다른 기록이 있으면 대조할 가치가 있다.",
        "설문에서 부정확한 답이 하나라도 나오면 설문 전체는 쓸모없다는 뜻이다.",
        "설문과 기록이 다를 때는 참가자가 언제나 일부러 거짓말한 것으로 판단해야 한다.",
        "사람이 스스로 말한 내용은 기록보다 항상 정확하므로 비교할 필요가 없다는 뜻이다.",
        "참가자가 자기 경험을 알기 때문에 답이 연구자가 기대하는 방향으로 바뀌지 않는다는 뜻이다."
      ],
      explanation:"설문이 유익하더라도 답이 실제 행동을 정확히 옮겼다고 가정할 수는 없어서 다른 기록이 있으면 대조할 가치가 있다."
    }
  ]],
  ['2023-2-06/30',[
    {
      choices:[
        "같은 무역 규정도 비용을 감당하는 능력에 따라 생산자마다 다른 부담을 주므로 규정의 의도와 실제 효과를 함께 봐야 한다.",
        "식품 안전 기준을 모두 없애는 것이 작은 농장과 큰 회사가 공정하게 경쟁하는 유일한 방법이다.",
        "검사비의 액수가 같다면 규모가 다른 농장에도 규정이 같은 부담이 된다.",
        "수입 규정의 효과는 국내 농산물 가격만 보면 충분히 판단할 수 있다.",
        "부유한 나라가 농가를 지원하면 해외 농가가 자국으로 수출하기 쉬워진다."
      ],
      explanation:"같은 무역 규정도 비용을 감당하는 능력에 따라 생산자마다 다른 부담을 주므로 규정의 의도와 실제 효과를 함께 봐야 한다."
    },
    {
      quote:"The rule does not have to name the small farm for this difference to matter.",
      choices:[
        "규정의 문구가 특정 농장을 가리키지 않더라도 비용을 감당하기 어려운 작은 농장에는 사실상 더 큰 장벽이 될 수 있다.",
        "작은 농장 이름을 명시하지 않은 규정은 법적으로 어떤 소규모 생산자에게도 적용되지 않는다.",
        "큰 회사와 작은 농장이 같은 검사를 받는다면 검사 기준이 수출에 미치는 효과도 같다.",
        "규정이 작은 농장을 보호할 목적이 아니면 농장 규모를 따로 고려해선 안 된다는 뜻이다.",
        "검사비가 크다면 수출 농장에 어떤 안전 기준도 적용할 수 없다는 뜻이다."
      ],
      explanation:"규정의 문구가 특정 농장을 가리키지 않더라도 비용을 감당하기 어려운 작은 농장에는 사실상 더 큰 장벽이 될 수 있다."
    }
  ]],
  ['2023-2-06/31',[
    {
      choices:[
        "환경 규제에 대응해 생산 방식을 바꾸면 오염을 줄이면서 제품과 생산 과정도 개선할 수 있다.",
        "화훼 재배 과정에서 꽃의 품질을 유지하려면 이전과 같은 종류의 농약을 계속 사용해야 한다.",
        "온실의 오염을 줄이는 가장 효과적인 방법은 재배하는 꽃의 종류를 한 가지로 정하는 것이다.",
        "정부의 농약 기준은 재배업자의 생산 기술이 이미 개선된 뒤에 생긴다.",
        "꽃이 자라는 조건을 더 잘 통제하면 농약과 물 사용량을 함께 늘려야 한다."
      ],
      explanation:"환경 규제에 대응해 생산 방식을 바꾸면 오염을 줄이면서 제품과 생산 과정도 개선할 수 있다."
    },
    {
      quote:"Lower pollution did not have to mean a lower quality product.",
      choices:[
        "꽃 재배 사례는 환경 기준을 지키는 과정이 품질 저하로 이어질 필요가 없고 새로운 생산 방법이 두 목표를 함께 달성할 수 있음을 보여 준다.",
        "품질이 낮아지지 않은 것은 재배업자가 실제로 농약을 줄이지 않았기 때문이라는 뜻이다.",
        "오염을 줄이려면 꽃 재배에 필요한 품질 기준부터 낮추어야 한다는 뜻이다.",
        "농약 사용을 줄이면 모든 생산 시설이 비용 없이 즉시 개선된다는 뜻이다.",
        "물 순환 방식으로는 오염을 줄일 수 있지만 온실에서 자라는 꽃의 상태에는 영향을 줄 수 없다."
      ],
      explanation:"꽃 재배 사례는 환경 기준을 지키는 과정이 품질 저하로 이어질 필요가 없고 새로운 생산 방법이 두 목표를 함께 달성할 수 있음을 보여 준다."
    }
  ]],
  ['2023-2-06/32',[
    {
      choices:[
        "일의 가치를 매길 때는 걸린 시간과 함께 숙련된 해결 능력과 고객이 얻은 결과를 살펴야 한다.",
        "같은 결과라면 더 오래 걸린 작업이 더 많은 노력을 보여 주기 때문에 가격이 높아야 한다.",
        "수리 기술을 평가하는 가장 쉬운 방법은 기사에게 작업의 모든 절차를 설명하게 하는 것이다.",
        "빠르게 완료한 수리에 높은 요금을 책정할 수 있는 경우는 작업이 고객에게 처음인 때뿐이다.",
        "고객이 수리 과정에 참여하면 수리 결과의 가치와 걸린 시간이 비례하게 된다."
      ],
      explanation:"일의 가치를 매길 때는 걸린 시간과 함께 숙련된 해결 능력과 고객이 얻은 결과를 살펴야 한다."
    },
    {
      quote:"They can see how much time the worker spent even if they cannot see how much training the work took.",
      choices:[
        "고객은 소요 시간은 쉽게 볼 수 있지만 그 시간을 줄인 기술과 훈련은 보기 어려워 숙련의 가치를 과소평가할 수 있다.",
        "긴 시간이 걸린 수리공이 보이지 않는 훈련까지 더 많이 받았다고 볼 수 있다는 뜻이다.",
        "고객이 기술자의 훈련 과정에 직접 참여하면 수리 시간이 가치의 유일한 기준이 된다는 뜻이다.",
        "작업 시간을 쉽게 파악할 수 있으므로 복구된 파일의 상태까지 비교할 필요가 없다는 뜻이다.",
        "빨리 수리한 기술자는 복잡한 문제를 피했기에 고객에게 제공한 가치도 작다는 뜻이다."
      ],
      explanation:"고객은 소요 시간은 쉽게 볼 수 있지만 그 시간을 줄인 기술과 훈련은 보기 어려워 숙련의 가치를 과소평가할 수 있다."
    }
  ]],
  ['2023-2-06/33',[
    {
      choices:[
        "나이가 들어 지식이 많아져도 책의 낯선 관점을 충분히 생각해 보면 배울 기회를 놓치지 않을 수 있다.",
        "책이 사람의 생각을 오래 바꾸는 시기는 어린 시절로 제한된다.",
        "스스로 판단하려면 책을 읽을 때 기존 생각과 다른 주장은 빨리 걸러내는 것이 좋다.",
        "책에서 배운 내용을 제대로 이해하려면 글쓴이의 주장에 동의해야 한다.",
        "어린 독자는 경험이 적어서 새로운 생각을 읽어도 생활 속에 적용하기 어렵다."
      ],
      explanation:"나이가 들어 지식이 많아져도 책의 낯선 관점을 충분히 생각해 보면 배울 기회를 놓치지 않을 수 있다."
    },
    {
      quote:"It is possible to disagree with a writer after thinking seriously about what the writer says.",
      choices:[
        "새 생각을 열린 태도로 검토하는 것과 마지막에 그 생각을 받아들이는 것은 다른 일이다.",
        "글쓴이를 진지하게 생각한다는 것은 결국 그 주장에 동의한다는 뜻이다.",
        "독립적으로 생각하려면 글쓴이의 이유를 검토하기 전에 반대부터 해야 한다는 뜻이다.",
        "의견이 다른 책은 같은 주장을 반복해서 읽어도 배울 점이 없다는 뜻이다.",
        "독서에서 자신의 생각을 지키려면 낯선 의견을 들어 보는 일을 피해야 한다는 뜻이다."
      ],
      explanation:"새 생각을 열린 태도로 검토하는 것과 마지막에 그 생각을 받아들이는 것은 다른 일이다."
    }
  ]],
  ['2023-2-06/34',[
    {
      choices:[
        "많은 사람이 믿는 생각도 실제 근거와 타당성을 따로 확인해야 하며, 그 검토가 변화를 만들 수 있다.",
        "새 주장이 기존 상식과 다르면 다수의 지지를 먼저 얻을 때까지 판단을 미뤄야 한다.",
        "역사적 변화는 주로 많은 사람이 새로운 생각을 동시에 떠올렸을 때 일어났다.",
        "널리 받아들여진 생각은 사회를 안정시키므로 그 근거를 다시 확인할 필요가 적다.",
        "다른 의견을 말하는 사람이 있으면 소수 의견을 다수 의견보다 먼저 받아들여야 한다."
      ],
      explanation:"많은 사람이 믿는 생각도 실제 근거와 타당성을 따로 확인해야 하며, 그 검토가 변화를 만들 수 있다."
    },
    {
      quote:"The size of a group tells us how a lot of people agree, not why they agree.",
      choices:[
        "동의하는 사람이 많다는 사실만으로는 그 생각을 지지하는 이유가 충분한지 판단할 수 없다.",
        "다수의 의견에는 이유가 없고 소수의 의견에는 언제나 타당한 이유가 있다는 뜻이다.",
        "많은 사람의 지지를 받은 주장이 사실이라도 실제 탐구에는 사용할 수 없다는 뜻이다.",
        "찬성자 수를 모르면 어떤 생각에 근거가 있는지 전혀 확인할 수 없다는 뜻이다.",
        "다수의 의견을 확인한 다음에는 소수 의견의 이유를 조사할 필요가 없다는 뜻이다."
      ],
      explanation:"동의하는 사람이 많다는 사실만으로는 그 생각을 지지하는 이유가 충분한지 판단할 수 없다."
    }
  ]],
  ['2023-2-06/35',[
    {
      choices:[
        "런던 택시 운전의 사례는 길 이름 암기를 넘어 공간 관계를 익히는 일에 기억력이 오래 활용된다는 것을 보여 준다.",
        "런던 택시 시험은 복잡한 도시에 사는 사람 누구나 별다른 준비 없이 통과할 수 있다.",
        "런던 택시 운전사가 되는 핵심은 도로 연결보다 도로 이름을 빠르게 외우는 데 있다.",
        "택시 운전사 뇌의 차이는 도시를 배운 경험과 관계없이 출생 때부터 확정된다.",
        "운전 시험에 필요한 기억은 매번 다르므로 여러 경로를 반복해서 학습할 필요가 없다."
      ],
      explanation:"런던 택시 운전의 사례는 길 이름 암기를 넘어 공간 관계를 익히는 일에 기억력이 오래 활용된다는 것을 보여 준다."
    },
    {
      quote:"Learning a city means more than remembering a list of names.",
      choices:[
        "운전사는 길을 개별 정보로 저장하는 데 그치지 않고 서로 어떻게 이어지는지 알아야 실제 경로를 계획할 수 있다.",
        "거리 이름을 외우는 일은 도시를 배울 때 아무 도움이 되지 않는다는 뜻이다.",
        "같은 거리 이름을 많이 외우면 방향 전환이나 거리 사이의 연결은 따로 볼 필요가 없다는 뜻이다.",
        "뇌의 공간 기억 영역의 크기만 알면 택시 운전 시험 합격 여부를 정확히 판단할 수 있다.",
        "운행할 경로를 기억하는 일은 손님이 길을 물어볼 때만 필요하다는 뜻이다."
      ],
      explanation:"운전사는 길을 개별 정보로 저장하는 데 그치지 않고 서로 어떻게 이어지는지 알아야 실제 경로를 계획할 수 있다."
    }
  ]],
  ['2023-2-06/36',[
    {
      choices:[
        "수입 철강에 붙인 관세는 철강업을 보호할 수 있지만 철강을 재료로 쓰는 다른 업종에는 비용이 될 수 있다.",
        "관세 정책의 효과는 수입품 가격만 보면 알 수 있어 국내 산업의 비용을 살필 필요가 없다.",
        "철강 관세가 생기면 자동차 업체와 철강 업체는 항상 같은 정도로 이익을 얻는다.",
        "철강 가격이 오를 때 자동차 업체는 판매량과 고용을 유지하면서 가격을 꼭 낮추게 된다.",
        "철강업 보호 정책이 자동차 시장에 영향을 주면 처음 정한 정책 목표가 반드시 실패한다."
      ],
      explanation:"수입 철강에 붙인 관세는 철강업을 보호할 수 있지만 철강을 재료로 쓰는 다른 업종에는 비용이 될 수 있다."
    },
    {
      quote:"The rule may do part of what its makers wanted and still have a cost elsewhere.",
      choices:[
        "관세로 철강업의 경쟁을 돕는 목표는 일부 이루어져도 자동차 업체의 비용이나 고용에는 문제가 생길 수 있다.",
        "국내 철강업 보호가 일부 성공했다면 자동차 업종에서 비용이 늘었을 가능성은 없다.",
        "관세의 비용은 외국 철강 판매자가 전부 부담하므로 국내 생산자의 계산에는 들어가지 않는다.",
        "관세 때문에 자동차 업체의 비용이 늘면 철강업 보호도 전혀 이루어지지 않았다는 뜻이다.",
        "자동차 가격이 변화하면 그 영향을 줄이기 위해 철강 업체의 생산 비용이 반드시 떨어진다는 뜻이다."
      ],
      explanation:"관세로 철강업의 경쟁을 돕는 목표는 일부 이루어져도 자동차 업체의 비용이나 고용에는 문제가 생길 수 있다."
    }
  ]],
  ['2023-2-06/37',[
    {
      choices:[
        "지역을 보호하더라도 기후 변화로 서식 조건이 달라지면 그곳에서만 사는 종은 살아남기 어렵다.",
        "보호 구역의 면적을 크게 하면 변화한 기후 조건도 쉽게 이전 상태로 돌릴 수 있다.",
        "코스타리카에서 황금두꺼비가 사라진 주된 까닭은 보호된 숲에서 나무를 직접 베어냈기 때문이다.",
        "살던 숲이 건조해지면 같은 종이 많이 사는 다른 곳으로 이동할 수 있어 문제가 작다.",
        "구름이 더 높은 곳에 머물면 숲이 받는 수분이 늘어나 지역 종이 살기 좋아진다."
      ],
      explanation:"지역을 보호하더라도 기후 변화로 서식 조건이 달라지면 그곳에서만 사는 종은 살아남기 어렵다."
    },
    {
      quote:"A sign saying that a forest is protected cannot keep its clouds in place.",
      choices:[
        "사람의 직접적인 훼손을 막는 조치만으로는 온난화가 구름 높이와 숲의 수분에 미치는 영향을 차단할 수 없다.",
        "보호 구역의 표지판은 의미가 없으므로 사람의 벌목이나 개발을 막아도 종 보전에 도움이 되지 않는다.",
        "숲에서 구름의 높이를 조절하면 바로 황금두꺼비가 다른 지역에서도 번식할 수 있다.",
        "숲을 보호한다는 표지판을 세우면 구름이 지나는 방향이 바뀌어 숲이 건조해진다는 뜻이다.",
        "숲이 건조해져도 보호 구역 지정으로 그곳에만 사는 종의 생존이 보장된다는 뜻이다."
      ],
      explanation:"사람의 직접적인 훼손을 막는 조치만으로는 온난화가 구름 높이와 숲의 수분에 미치는 영향을 차단할 수 없다."
    }
  ]],
  ['2023-2-06/38',[
    {
      choices:[
        "두 일이 함께 나타난다는 관찰만으로 원인을 정할 수 없으며, 다른 조건을 비슷하게 유지한 실험이 원인 판단에 도움이 된다.",
        "관찰 대상을 넓히면 아침 식사와 운동이 동시에 달라도 어느 쪽이 원인인지 결정할 수 있다.",
        "실험에서 원인을 찾으려면 의미 있어 보이는 조건을 가능한 많이 한꺼번에 바꿔야 한다.",
        "실제 집단을 관찰하는 방법은 연구 가설을 세우는 데에도 쓸 수 없다.",
        "두 집단의 결과가 다르면 두 집단이 가장 자주 하는 행동이 원인이라고 볼 수 있다."
      ],
      explanation:"두 일이 함께 나타난다는 관찰만으로 원인을 정할 수 없으며, 다른 조건을 비슷하게 유지한 실험이 원인 판단에 도움이 된다."
    },
    {
      quote:"Seeing two things happen together is a start.",
      choices:[
        "두 현상이 함께 일어나는 관찰은 원인 후보를 알려 줄 뿐이며, 다른 후보와 구분하는 비교가 더 필요하다.",
        "두 현상이 함께 일어났다는 사실에서 어느 쪽이 먼저 원인이 되었는지 바로 판단할 수 있다.",
        "함께 일어나는 두 일이 있으면 둘 중 하나는 연구할 가치가 없다는 뜻이다.",
        "두 현상이 연관돼 보이면 다른 조건을 비슷하게 하는 실험은 오히려 방해된다는 뜻이다.",
        "연구자는 관찰한 관계가 실제일 때만 실험으로 확인할 수 있다는 뜻이다."
      ],
      explanation:"두 현상이 함께 일어나는 관찰은 원인 후보를 알려 줄 뿐이며, 다른 후보와 구분하는 비교가 더 필요하다."
    }
  ]],
  ['2023-2-06/39',[
    {
      choices:[
        "다양한 식물성 식품을 먹으면 한 가지 식품에 치우칠 때보다 여러 종류의 식물 성분과 영양분을 섭취할 수 있다.",
        "식물성 식품은 색이 짙을수록 모든 영양소가 더 많이 들어 있다.",
        "지중해식 식단의 주된 장점은 보라색 식품만 골라서 먹는 데 있다.",
        "식물의 색은 보기에 좋을 뿐 먹을 때 들어오는 성분의 차이와는 관계가 없다.",
        "같은 양이라면 어떤 식물성 식품을 고르든 종류가 달라져도 얻는 성분은 같다."
      ],
      explanation:"다양한 식물성 식품을 먹으면 한 가지 식품에 치우칠 때보다 여러 종류의 식물 성분과 영양분을 섭취할 수 있다."
    },
    {
      quote:"A colorful plate can be an easy way to think about that difference.",
      choices:[
        "알록달록한 접시는 색 자체를 먹으라는 뜻이 아니라 여러 식물을 골라 다양한 성분을 섭취하는 모습을 떠올리게 한다.",
        "접시가 알록달록하면 음식의 실제 영양분을 확인할 필요가 없다는 뜻이다.",
        "같은 식물을 물들여 색만 다르게 하면 다른 식물 성분을 먹은 효과를 낼 수 있다.",
        "식단을 다양하게 구성하려면 색이 없는 곡류나 견과류부터 제외해야 한다는 뜻이다.",
        "채소와 과일의 색이 다르면 영양소의 종류가 전부 겹치지 않는다는 뜻이다."
      ],
      explanation:"알록달록한 접시는 색 자체를 먹으라는 뜻이 아니라 여러 식물을 골라 다양한 성분을 섭취하는 모습을 떠올리게 한다."
    }
  ]],
  ['2023-2-06/40',[
    {
      choices:[
        "고개를 끄덕이는 동작은 동의의 표현일 뿐 아니라, 의식하지 않는 동안 대상에 대한 선호에도 영향을 줄 수 있다.",
        "고개 움직임은 자신의 선호를 표현하지만 대상에 대한 느낌을 바꿀 수는 없다.",
        "사람들은 좌우로 움직이는 그림을 볼 때 위아래로 움직이는 그림보다 언제나 더 즐거워한다.",
        "대상을 좋게 평가하려면 먼저 고개를 의식적으로 끄덕이기로 결정해야 한다.",
        "움직이는 그림을 본 실험에서 참가자의 선호를 바꾼 주된 요인은 그림의 색 차이였다."
      ],
      explanation:"고개를 끄덕이는 동작은 동의의 표현일 뿐 아니라, 의식하지 않는 동안 대상에 대한 선호에도 영향을 줄 수 있다."
    },
    {
      quote:"The passage suggests that a similar movement may still affect how an item feels, even when a person does not notice why.",
      choices:[
        "좋아한다는 신호를 보내려는 의도가 없어도 우연히 따라 한 끄덕임 같은 동작이 대상의 느낌에 작용했을 수 있다.",
        "참가자들이 끄덕일 의도가 없었다는 사실은 몸의 움직임이 선호와 무관함을 보여 준다.",
        "고개를 움직일 수 없으면 화면 속 그림의 특징을 제대로 보고 평가하지 못한다는 뜻이다.",
        "관찰하라는 지시보다 좋다고 답하라는 지시가 참가자의 선호에 더 영향을 미쳤다는 뜻이다.",
        "고개 움직임이 의식되지 않을 때는 참가자가 실험 질문에도 의식적으로 답하지 못한다는 뜻이다."
      ],
      explanation:"좋아한다는 신호를 보내려는 의도가 없어도 우연히 따라 한 끄덕임 같은 동작이 대상의 느낌에 작용했을 수 있다."
    }
  ]],
  ['2023-3-07/20',[
    {
      choices:[
        "휴대전화는 알림 소리가 없어도 주의를 끌 수 있어, 잠시 떨어져 두는 것이 마음 편히 쉬는 데 도움이 된다.",
        "혼자 있을 때 알림을 끄면 휴대전화를 멀리하는 것과 같은 효과를 얻을 수 있다.",
        "휴대전화 알림 때문에 생기는 불안은 대부분 누가 연락했는지 알 수 없어서 생긴다.",
        "휴대전화를 필요한 상황에도 쓰지 않아야 쉬는 시간의 긴장이 줄어든다.",
        "쉬는 동안 휴대전화를 덜 보는 가장 좋은 방법은 매번 받은 연락을 빠르게 처리하는 것이다."
      ],
      explanation:"휴대전화는 알림 소리가 없어도 주의를 끌 수 있어, 잠시 떨어져 두는 것이 마음 편히 쉬는 데 도움이 된다."
    },
    {
      quote:"A silent phone can still be a reminder of unfinished business.",
      choices:[
        "휴대전화의 존재만으로도 아직 확인하지 않은 일이 있다는 생각이 들어 주의가 기기로 돌아갈 수 있다.",
        "소리가 나지 않으면 사용자의 마음은 더 이상 휴대전화에 영향을 받지 않는다.",
        "휴대전화에서 끝내지 못한 일은 항상 소리 없는 알림으로 표시된다.",
        "휴대전화를 멀리 두면 연락해야 할 일이 실제로 없어지는 경우가 많다.",
        "중요한 연락이 오지 않는 시간에는 휴대전화를 눈앞에 두어도 주의가 산만해지지 않는다."
      ],
      explanation:"휴대전화의 존재만으로도 아직 확인하지 않은 일이 있다는 생각이 들어 주의가 기기로 돌아갈 수 있다."
    }
  ]],
  ['2023-3-07/23',[
    {
      choices:[
        "온라인 소통은 관계를 도울 수 있지만, 선별된 삶과 자신을 비교하다 보면 소외감이 커지고 화면에 더 의존할 수 있다.",
        "멀리 떠난 친구와 연락하려면 온라인에서는 실제 생활의 어려움을 보여 주지 않는 편이 좋다.",
        "소셜 미디어에서 다른 사람의 생활을 많이 볼수록 대면 관계에서도 자신감이 높아진다.",
        "온라인 관계가 대면 관계와 다른 이유는 소셜 미디어가 친분의 지속 기간을 줄이기 때문이다.",
        "휴대전화는 이미 친한 친구와 연락할 때는 관계를 약하게 하지만 새 친구를 사귀는 데는 도움이 된다."
      ],
      explanation:"온라인 소통은 관계를 도울 수 있지만, 선별된 삶과 자신을 비교하다 보면 소외감이 커지고 화면에 더 의존할 수 있다."
    },
    {
      quote:"The very same tool can help two friends stay close or deepen a feeling of distance.",
      choices:[
        "온라인 도구의 효과는 사용 방식에 달려 있어, 연락을 이어 주는 데 쓰일 수도 있고 비교와 회피의 악순환에 쓰일 수도 있다.",
        "온라인 도구로 연락을 자주 하면 친구 사이의 물리적인 거리가 언제나 심리적인 거리로 이어진다.",
        "온라인에서 보이는 사람들의 일상은 실제 모습과 같으므로 비교가 정확해진다는 뜻이다.",
        "화면에서 느끼는 소외감은 이용 시간을 줄이는 계기가 되어 자연스럽게 대면 활동을 늘린다.",
        "멀리 있는 친구와의 직접 통화는 소셜 미디어와 달리 관계에 영향을 주지 않는다는 뜻이다."
      ],
      explanation:"온라인 도구의 효과는 사용 방식에 달려 있어, 연락을 이어 주는 데 쓰일 수도 있고 비교와 회피의 악순환에 쓰일 수도 있다."
    }
  ]],
  ['2023-3-07/24',[
    {
      choices:[
        "멜로디의 큰 도약은 듣는 사람에게 돌아올 방향을 예상하게 하며, 작곡가는 그 기대를 이용해 놀라움과 긴장을 조절한다.",
        "멜로디에서 큰 도약이 일어나면 다음 음은 반드시 처음 음으로 돌아가야 한다.",
        "청자는 익숙한 작은 음정의 움직임보다 큰 음정의 변화를 알아차리기 어렵다.",
        "곡을 듣는 사람이 예상한 방향으로 음이 움직이면 긴장감은 모두 사라진다.",
        "작곡가는 화음의 종류를 바꾸어야만 다음 음에 대한 청자의 기대를 만들 수 있다."
      ],
      explanation:"멜로디의 큰 도약은 듣는 사람에게 돌아올 방향을 예상하게 하며, 작곡가는 그 기대를 이용해 놀라움과 긴장을 조절한다."
    },
    {
      quote:"It gives the listener part of what they expect without ending the feeling of tension.",
      choices:[
        "도약 뒤 반대 방향으로 일부 돌아오는 음은 기대를 조금 충족시키면서도 선율이 아직 끝나지 않았다는 느낌을 남긴다.",
        "큰 도약을 들은 사람은 다음 음이 더 큰 폭으로 같은 방향으로 움직이기를 기대한다.",
        "기대했던 방향의 음이 나오면 긴장이 완전히 사라져 한 구절이 반드시 끝난다.",
        "다음 음은 앞의 큰 도약과 무관하므로 처음 음을 향하는 움직임에 특별한 역할이 없다.",
        "돌아오는 음이 첫 음과 정확히 같기 때문에 처음 도약이 주었던 놀라움도 모두 없어졌다는 뜻이다."
      ],
      explanation:"도약 뒤 반대 방향으로 일부 돌아오는 음은 기대를 조금 충족시키면서도 선율이 아직 끝나지 않았다는 느낌을 남긴다."
    }
  ]],
  ['2023-3-07/29',[
    {
      choices:[
        "유인원의 높은 지능은 복잡한 사회생활만으로 설명하기 어려워, 그 능력이 처음 발달한 다른 배경도 살펴야 한다.",
        "유인원의 몸에 비해 큰 뇌는 거울 속 모습을 알아보는 훈련 때문에 발달했다.",
        "집단 속 경쟁에서 생기는 문제만 설명하면 모든 유인원의 지능 발달을 충분히 설명할 수 있다.",
        "오랑우탄은 다른 유인원보다 동료를 자주 만나기 때문에 유독 복잡한 사회 능력을 얻었다.",
        "무리생활을 하는 원숭이와 유인원은 몸 크기에 비해 비슷한 크기의 뇌를 가진다."
      ],
      explanation:"유인원의 높은 지능은 복잡한 사회생활만으로 설명하기 어려워, 그 능력이 처음 발달한 다른 배경도 살펴야 한다."
    },
    {
      quote:"Orangutans are intelligent even though they meet their neighbors relatively rarely.",
      choices:[
        "동료를 드물게 만나는 동물도 높은 지능을 보인다는 점은 사회적 접촉이 지능의 발달을 설명하는 유일한 요인이 아님을 보여 준다.",
        "오랑우탄의 지능이 높다는 사실은 오랑우탄이 실제로 다른 유인원보다 더 자주 동료를 만난다는 증거다.",
        "사회생활은 지능을 사용하는 데 어떤 도움도 주지 않았다는 결론을 얻을 수 있다.",
        "오랑우탄의 생활에서 예외가 발견되면 유인원 간 뇌 크기 비교는 의미를 잃는다는 뜻이다.",
        "오랑우탄 사례에서 유인원의 지능이 먹이 획득을 위해 생겼다는 사실이 확실히 입증된다."
      ],
      explanation:"동료를 드물게 만나는 동물도 높은 지능을 보인다는 점은 사회적 접촉이 지능의 발달을 설명하는 유일한 요인이 아님을 보여 준다."
    }
  ]],
  ['2023-3-07/30',[
    {
      choices:[
        "익힌 음식은 씹기 쉬워져 치아의 역할뿐 아니라 식사에 쓰는 시간과 그 밖의 활동 시간에도 영향을 준다.",
        "조리로 음식이 부드러워지면 단단한 재료를 부수는 치아가 더 많이 필요해진다.",
        "사람마다 음식을 씹는 시간이 다른 것은 조리보다 먹을 수 있는 식재료 수에 달려 있다.",
        "음식을 익히는 일은 식사 준비에는 영향을 주지만 음식을 씹는 데 드는 노력은 줄이지 못한다.",
        "씹는 시간이 줄면 식사에 쓰던 시간이 불가피하게 추가로 요리하는 데 전부 쓰인다."
      ],
      explanation:"익힌 음식은 씹기 쉬워져 치아의 역할뿐 아니라 식사에 쓰는 시간과 그 밖의 활동 시간에도 영향을 준다."
    },
    {
      quote:"The effect of cooking therefore reaches beyond the meal itself.",
      choices:[
        "적게 씹고도 먹을 수 있게 되면 식사에서 절약한 시간을 도구를 만들거나 거처를 손보는 데 쓸 수 있다.",
        "조리가 식사를 넘어 영향을 준다는 말은 음식을 익히면 하루에 먹어야 하는 횟수가 늘어난다는 뜻이다.",
        "조리가 치아의 역할을 바꾸더라도 식사 밖 활동의 시간은 온전히 그대로라는 뜻이다.",
        "익힌 음식을 씹어 아낀 시간은 음식을 다시 잘게 써는 데 모두 들어간다는 뜻이다.",
        "식사 시간이 줄었다는 사실은 익힌 음식이 생음식보다 영양가가 언제나 높다는 뜻이다."
      ],
      explanation:"적게 씹고도 먹을 수 있게 되면 식사에서 절약한 시간을 도구를 만들거나 거처를 손보는 데 쓸 수 있다."
    }
  ]],
  ['2023-3-07/31',[
    {
      choices:[
        "배움은 새로운 정보로 기존 이해를 고치면서, 이미 알던 내용을 다른 방식으로 활용할 수 있게 한다.",
        "어릴 때 배운 잘못된 내용을 잊어야만 같은 주제를 새롭게 이해할 수 있다.",
        "새로운 정보는 이전 경험을 대신할 뿐 그 경험이 갖는 의미를 바꾸지는 않는다.",
        "기존에 알던 내용을 계속 알아볼 수 있다면 생각은 아직 바뀌지 않은 것이다.",
        "다른 사람의 관점을 이해하려면 자신이 이전에 믿었던 내용을 그대로 계속 믿어야 한다."
      ],
      explanation:"배움은 새로운 정보로 기존 이해를 고치면서, 이미 알던 내용을 다른 방식으로 활용할 수 있게 한다."
    },
    {
      quote:"The child can still recognize pictures of Santa, explain the story, and understand why a younger child might believe it.",
      choices:[
        "산타를 실제 인물로 믿지 않게 된 뒤에도 이야기에 대한 기억을 활용해 이야기와 동생의 관점을 이해할 수 있다.",
        "산타 그림을 알아본다는 것은 아이가 여전히 이전과 똑같이 산타를 실제라고 믿는다는 뜻이다.",
        "어린 동생의 관점을 알아보려면 그 이야기를 처음부터 믿지 않았어야 한다는 뜻이다.",
        "새롭게 배운 사실은 이야기의 정확한 내용을 떠올리는 능력을 없앤다는 뜻이다.",
        "산타 이야기를 설명할 수 있다는 사실에서 새로운 사실을 이해하는 데 오래된 지식은 방해가 된다고 볼 수 있다."
      ],
      explanation:"산타를 실제 인물로 믿지 않게 된 뒤에도 이야기에 대한 기억을 활용해 이야기와 동생의 관점을 이해할 수 있다."
    }
  ]],
  ['2023-3-07/39',[
    {
      choices:[
        "널리 알려진 스포츠도 지역과 집단, 개인의 생활에 따라 의미와 중요성이 달라진다.",
        "어떤 스포츠가 전국적으로 유명하면 개인도 그 스포츠에 똑같은 흥미를 갖는다.",
        "스포츠의 문화적 의미를 비교하려면 국제 경기 규칙의 차이만 보면 된다.",
        "같은 이름의 스포츠라면 나라가 달라도 사람들이 떠올리는 경기는 항상 같다.",
        "지역마다 스포츠에 대한 관심의 차이는 있지만 뉴스에 자주 등장하는지는 그 차이와 관계가 없다."
      ],
      explanation:"널리 알려진 스포츠도 지역과 집단, 개인의 생활에 따라 의미와 중요성이 달라진다."
    },
    {
      quote:"Even a widely shared interest does not define everyone's experience in the same way.",
      choices:[
        "어떤 사회에서 축구가 널리 알려져 있더라도 모든 사람이 축구를 같은 정도로 즐기거나 일상에서 접하는 것은 아니다.",
        "많은 사람이 축구를 보고 즐긴다는 사실로 그 문화에서 축구가 중요하다고 판단할 수 없다는 뜻이다.",
        "한 개인이 럭비를 좋아하면 그 지역에 사는 사람들도 축구보다 럭비에 관심이 높다는 뜻이다.",
        "널리 알려진 스포츠라도 국경이 바뀌면 그 스포츠가 갖는 문화적 의미가 완전히 사라진다는 뜻이다.",
        "같은 스포츠를 다르게 경험하는 주된 이유는 지역에 따른 경기 규칙 차이뿐이라는 뜻이다."
      ],
      explanation:"어떤 사회에서 축구가 널리 알려져 있더라도 모든 사람이 축구를 같은 정도로 즐기거나 일상에서 접하는 것은 아니다."
    }
  ]],
  ['2023-2-09/40',[
    {
      choices:[
        "돕는 행동의 효과는 동기와 무관할 수 있지만, 어떤 동기에서 시작했는지에 따라 도움이 지속되는 기간은 달라질 수 있다.",
        "재난 보도를 듣고 괴로움을 느낀 사람만이 장기적으로 지원을 유지한다.",
        "어떤 이유로 선물을 주었는지 알면 받는 사람이 그 선물을 어떻게 사용할지도 알 수 있다.",
        "재난 직후에 한 도움은 이후에 한 도움보다 항상 효과가 작다.",
        "남에게 도움을 주는 사람은 대개 하나의 이유만 가지므로 두 동기가 겹치는 경우는 드물다."
      ],
      explanation:"돕는 행동의 효과는 동기와 무관할 수 있지만, 어떤 동기에서 시작했는지에 따라 도움이 지속되는 기간은 달라질 수 있다."
    },
    {
      quote:"After the first gift, the giver may no longer feel as upset.",
      choices:[
        "자신의 괴로움을 덜려고 돕던 사람은 마음이 진정되면, 받는 사람의 어려움이 계속되어도 도움을 멈출 수 있다.",
        "처음 도움을 주면 받는 사람의 어려움이 당일 모두 해결되어 다시 도울 이유가 없다는 뜻이다.",
        "주는 사람이 처음보다 편해진다는 사실에서 그가 받는 사람에게 아무런 도움도 주지 않았다고 볼 수 있다.",
        "마음이 편해진 기부자는 자신의 동기와 관계없이 반드시 계속 지원하게 된다는 뜻이다.",
        "한 번 도움을 주고 마음이 나아진 사람은 이후에 다른 종류의 재난도 돕지 않는다는 뜻이다."
      ],
      explanation:"자신의 괴로움을 덜려고 돕던 사람은 마음이 진정되면, 받는 사람의 어려움이 계속되어도 도움을 멈출 수 있다."
    }
  ]],
  ['2024-2-10/23',[
    {
      choices:[
        "기쁨과 고통은 순간마다 고정된 것이 아니며, 한쪽으로 크게 바뀐 뒤 몸이 균형을 되찾는 반응까지 함께 살펴야 한다.",
        "기쁨과 고통은 한 번 변하면 이전 수준으로 돌아오지 않는다.",
        "어떤 감정을 오래 느끼는지는 처음 경험의 강도만으로 판단할 수 있다.",
        "몸이 균형을 유지하는 가장 좋은 방법은 불편한 감정을 즉시 없애는 것이다.",
        "기분이 잠깐 좋아졌다면 그 뒤에 달라지는 기분은 앞선 경험과 관계가 없다."
      ],
      explanation:"기쁨과 고통은 순간마다 고정된 것이 아니며, 한쪽으로 크게 바뀐 뒤 몸이 균형을 되찾는 반응까지 함께 살펴야 한다."
    },
    {
      quote:"Think of a scale that moves when you put extra weight on one side.",
      choices:[
        "저울은 한쪽 감정이 크게 움직인 뒤 몸이 반대 방향의 반응을 일으키며 균형으로 돌아가려는 관계를 나타낸다.",
        "저울은 사람이 경험마다 느끼는 기쁨과 고통을 숫자로 정확하게 측정할 수 있음을 나타낸다.",
        "추를 올린 저울은 한 번 기운 몸의 상태가 다시는 반대 방향으로 움직이지 않음을 보여 준다.",
        "저울의 두 접시는 한 감정의 변화가 다른 감정과 전혀 관련이 없음을 비유한다.",
        "균형을 맞추려면 언제나 가장 강한 기쁨을 더 크게 만들어야 한다는 뜻이다."
      ],
      explanation:"저울은 한쪽 감정이 크게 움직인 뒤 몸이 반대 방향의 반응을 일으키며 균형으로 돌아가려는 관계를 나타낸다."
    }
  ]],
  ['2024-2-10/39',[
    {
      choices:[
        "홉스는 서로 신뢰해서가 아니라 공통의 불안과 안전에 대한 필요 때문에 사람들이 규칙을 집행할 권력에 동의한다고 보았다.",
        "정치공동체는 사람들이 먼저 서로 좋아하게 된 뒤에만 처음 만들어질 수 있다.",
        "약속을 어겨도 누구도 제재할 수 없을 때 오히려 사람들이 상대의 말을 더 믿는다.",
        "홉스는 사람들이 다른 사람을 먼저 돕고 싶은 마음으로 공통의 권력을 받아들인다고 보았다.",
        "규칙이 없는 상태에서는 각자 자신을 보호할 방법을 찾으면 공동의 두려움도 자연히 사라진다."
      ],
      explanation:"홉스는 서로 신뢰해서가 아니라 공통의 불안과 안전에 대한 필요 때문에 사람들이 규칙을 집행할 권력에 동의한다고 보았다."
    },
    {
      quote:"A shared fear can give them a reason to act together.",
      choices:[
        "상대의 행동을 두려워하는 사람들도 같은 규칙을 집행해 안전을 도울 제도가 필요하다는 데에는 의견을 모을 수 있다.",
        "사람들이 두려움을 느끼면 누구도 규칙에 동의할 수 없어 각자 행동할 수밖에 없다는 뜻이다.",
        "공동으로 느끼는 두려움이 사라진 뒤에야 사람들은 규칙을 집행할 권력에 동의한다는 뜻이다.",
        "함께 행동할 수 있다는 것은 먼저 모든 사람이 다른 사람을 좋아하고 신뢰하게 된다는 뜻이다.",
        "사람들이 같은 불안에 공감하면 각자가 규칙을 지키므로 이를 집행할 공통 권력은 필요 없다는 뜻이다."
      ],
      explanation:"상대의 행동을 두려워하는 사람들도 같은 규칙을 집행해 안전을 도울 제도가 필요하다는 데에는 의견을 모을 수 있다."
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
  const text = sentence.trim().replace(/^(?:그러나|하지만|따라서|결국|또한|예를 들어|예컨대)[,\s]+/,'');
  const attribution = /^(?:(?:이 |위 )?(?:글(?:에서는|에서|은)|지문(?:에서는|에서|은)|본문(?:에서는|에서|은)|구절(?:에서는|에서|은))|(?:필자|저자|글쓴이|작가|저술가)는)\s+/;
  const rest = text.replace(attribution,'');
  const indirect = rest.match(/^(.+?)(?:다고|라고|는다고)\s+(?:말합니다|설명합니다|강조합니다|주장합니다|지적합니다|제안합니다|말한다|설명한다|강조한다|주장한다|지적한다|제안한다)\.?$/);
  if (!indirect) return text;
  const stem = indirect[1];
  if (/[이가](?:\s|$)/.test(stem) || /(?:한|는|있|없|되|었|였|같|많|작|크|하|이|아니)$/.test(stem)) {
    return rest.replace(/\s+$/,'');
  }
  return text;
}

function passageQuestionRows(passage) {
  const stop = new Set(['the','this','that','with','from','they','their','these','what','when','which','will','about','them','more','have','there','also','some','then','were','into','each','than','could','would','people','person','passage','example','says','helps','think','make','another','things','different','sometimes']);
  const scopeTerms = /^(?:(?:the passage|the author|the writer|the text)\s+(?:says|suggests|argues|concludes|claims|emphasizes|shows|explains why|urges|warns)|the (?:point|main|idea|lesson)|overall|in short|in the end|what matters|these examples show|the example shows)\b/i;
  const sceneTerms = /^(?:for example|for instance|imagine|think of|suppose|a person|a student|a child|a worker|a scientist|one day|one person|one student|one child|one shop|one company|one farmer)\b/i;
  const dependentStart = /^(?:(?:it|they|he|she|this|that|these|those|such|both)\s+(?!(?:means|shows|explains|suggests)\b)|doing (?:this|that)\b)/i;
  const examples = /\b(?:example|for instance|for example|imagine|suppose|picture a|think of)\b/i;
  const rows = passage.sentences.map(([english,translation],index) => ({
    english,korean:topicText(translation),index,
    central:scopeTerms.test(english),
    scene:sceneTerms.test(english),
    dependent:dependentStart.test(english),
    example:examples.test(english),
    terms:new Set((english.toLowerCase().match(/[a-z]{4,}/g) || [])
      .map(word => word.replace(/(?:ing|ed|s)$/,''))
      .filter(word => word.length > 3 && !stop.has(word)))
  }));
  const frequencies = new Map();
  for (const {terms} of rows) for (const term of terms) frequencies.set(term,(frequencies.get(term) || 0) + 1);
  const thematicWeight = row => [...row.terms].reduce((sum,word) => sum + Math.min(2.5,(frequencies.get(word) - 1) * .75),0);
  const last = rows.length - 1;
  const overlap = (a,b) => [...a.terms].reduce((n,word) => n + (b.terms.has(word) ? 1 : 0),0);
  for (const row of rows) {
    const position = row.index >= last - 2 ? 4 - (last - row.index) : row.index < 3 ? 1 : 0;
    row.topicScore = Math.min(7,thematicWeight(row)) + position + (row.central ? 9 : 0)
      - (row.scene ? 5 : 0) - (row.dependent ? 5 : 0) - (row.example ? 2 : 0)
      - (/\b\d+\b/.test(row.english) ? 3 : 0) - (row.korean.length < 18 ? 4 : 0);
  }
  return {rows,overlap};
}

function questionsFor(passage,key) {
  const authored = authoredReadingQuestions.get(key);
  if (authored) return authored;
  const {rows,overlap} = passageQuestionRows(passage);
  const ranked = [...rows].sort((a,b) => b.topicScore - a.topicScore);
  const topic = ranked[0];
  const details = rows.filter(row => row.korean !== topic.korean && !row.central)
    .sort((a,b) => overlap(b,topic) - overlap(a,topic)
      || Math.abs(a.korean.length - topic.korean.length) - Math.abs(b.korean.length - topic.korean.length));
  const options = [...new Set([...details,...ranked.filter(row => row.korean !== topic.korean)].map(row => row.korean))].slice(0,4);
  const topicQuestion = {
    choices:[topic.korean,...options],
    explanation:'이 선택지는 글에서 되풀이되는 핵심을 아우릅니다. 다른 보기가 글 전체의 요점인지, 이를 풀어 설명한 사례나 세부 사항인지 구별하세요.'
  };

  const pairs = [];
  for (const quote of rows) {
    if (quote.index === topic.index || quote.index === 0 || quote.korean.length < 17) continue;
    for (const claim of rows) {
      const distance = Math.abs(claim.index - quote.index);
      if (!distance || distance > 4 || claim.korean === quote.korean || claim.korean === topic.korean
          || claim.dependent || claim.korean.length < 20) continue;
      const shared = overlap(quote,claim);
      const explicitExample = /^(?:for example|for instance|imagine|think of|suppose|picture)\b/i.test(quote.english);
      const explainedAfter = /^(?:this|that|these (?:examples?|results?|cases?)|the example)\s+(?:shows?|means?|suggests?|helps? explain|illustrates?)\b/i.test(claim.english);
      const clarifiesClaim = explicitExample && claim.index < quote.index && distance <= 2 && !claim.scene;
      const explainsExample = explainedAfter && claim.index > quote.index && distance === 1;
      if (!(clarifiesClaim || explainsExample) || shared < 1) continue;
      pairs.push({quote,claim,score:shared * 4 + (distance === 1 ? 4 : 2)
        + (quote.example || quote.scene ? 5 : 0) + (claim.central ? 5 : 0)
        + Math.min(4,overlap(claim,topic) * 2) + (claim.index < quote.index ? 1 : 0)
        - (claim.scene ? 4 : 0) - (quote.central ? 4 : 0)});
    }
  }
  const pair = pairs.sort((a,b) => b.score - a.score)[0];
  if (pair) {
    const {quote,claim} = pair;
    const nearby = rows.filter(row => row.korean !== quote.korean && row.korean !== claim.korean
      && row.korean !== topic.korean && overlap(quote,row) < Math.max(2,overlap(quote,claim)))
      .sort((a,b) => overlap(claim,b) - overlap(claim,a) || Math.abs(b.index - quote.index) - Math.abs(a.index - quote.index));
    const alternatives = [...new Set([...nearby,...details].filter(row =>
      row.korean !== quote.korean && row.korean !== claim.korean && row.korean !== topic.korean)
      .map(row => row.korean))].slice(0,4);
    if (alternatives.length === 4) {
      return [topicQuestion,{
        quote:quote.english,
        prompt:'2. 다음 문장이 앞뒤 내용과 연결될 때 가장 직접적으로 보여 주는 것은?',
        choices:[claim.korean,...alternatives],
        explanation:'인용문이 나오는 부분을 앞뒤와 함께 읽으면 다음 내용과 연결돼요. ' + claim.korean
      }];
    }
  }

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
  const prompts = questions.map(({quote,choices,prompt},index) => {
    const field = element('fieldset','question');
    field.append(element('legend','',prompt || questionLabels[index]));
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

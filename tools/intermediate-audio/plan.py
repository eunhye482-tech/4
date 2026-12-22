# Give every 중급 reading sentence without audio an id (after the existing max, reusing ids for identical text).
import json,glob,os
R='/home/user/4'
def load(f):
    t=open(f,encoding='utf-8').read(); return json.loads(t[t.index('=')+1:].strip().rstrip(';'))
def files(d): return sorted(f for f in glob.glob(f'{R}/{d}/*.js') if not f.endswith(('index.js','vocabulary.js')))
text2id={}
for d in ['data','intermediate/data']:
    for f in files(d):
        for p in load(f):
            for s in p['sentences']:
                if len(s)>2 and s[2]: text2id.setdefault(s[0],s[2])
nxt=max(int(os.path.basename(p)[:-4]) for p in glob.glob(R+'/audio/*/*.mp3'))+1
new={}; ids={}; reused=0
for f in files('intermediate/data'):
    for p in load(f):
        for i,s in enumerate(p['sentences']):
            if len(s)>2 and s[2]: continue
            k=f"{os.path.basename(f)[:-3]}|{p['number']}|{i}"
            a=text2id.get(s[0])
            if a: reused+=1
            else: a=text2id[s[0]]=nxt; new[a]=s[0]; nxt+=1
            ids[k]=a
json.dump({'new':new,'ids':ids},open('/home/user/tts/plan.json','w'),ensure_ascii=False)
print('to fill',len(ids),'new clips',len(new),'reused',reused,'chars',sum(map(len,new.values())))
print(list(new.values())[:3], len({f"{k}" for k in ids}))

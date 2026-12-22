# 음성 저장소 전환 때 한 번 실행: 중급 문장에 새 음성 번호를 넣습니다(plan.json).
import json,os,glob
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..')
ids=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'plan.json'),encoding='utf-8'))['ids']
n=0
for f in sorted(glob.glob(R+'/intermediate/data/*.js')):
    if f.endswith(('index.js','vocabulary.js')): continue
    raw=open(f,encoding='utf-8',newline='').read()
    head,body=raw.split('=',1); data=json.loads(body.strip().rstrip(';'))
    for p in data:
        for i,s in enumerate(p['sentences']):
            a=ids.get(f"{os.path.basename(f)[:-3]}|{p['number']}|{i}")
            if a and not (len(s)>2 and s[2]):
                p['sentences'][i]=[s[0],s[1],a]+s[3:]; n+=1
    open(f,'w',encoding='utf-8',newline='').write(head+'= '+json.dumps(data,ensure_ascii=False,separators=(',',':'))+';\n')
print('filled',n)

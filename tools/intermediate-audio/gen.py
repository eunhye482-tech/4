# gen.py : make missing clips, Kokoro af_heart, 32k mono mp3 (same as class-materials/tools/audio.py). Resumable.
import json,os,re,subprocess,sys,time
from multiprocessing import Pool
OUT='/home/user/tts/out'; k=None
def init():
    global k
    import onnxruntime as rt
    from kokoro_onnx import Kokoro
    o=rt.SessionOptions(); o.intra_op_num_threads=1; o.inter_op_num_threads=1
    k=Kokoro.from_session(rt.InferenceSession('/opt/kokoro/kokoro-v1.0.onnx',o,providers=['CPUExecutionProvider']),'/opt/kokoro/voices-v1.0.bin')
def path(i): return f'{OUT}/{(int(i)-1)//512}/{i}.mp3'
def one(item):
    import soundfile as sf
    i,text=item
    t=re.sub(r'\(([a-e]|[A-D])\)\s*','',re.sub(r'\s*[—–―]\s*',', ',text)).replace('“','"').replace('”','"').replace('’',"'")
    try:
        a,sr=k.create(t,voice='af_heart',speed=0.95,lang='en-us')
        f=path(i); os.makedirs(os.path.dirname(f),exist_ok=True); w=f'/tmp/c_{i}.wav'
        sf.write(w,a,sr)
        subprocess.run(['ffmpeg','-loglevel','error','-y','-i',w,'-ac','1','-b:a','32k',f+'.part','-f','mp3'] if False else ['ffmpeg','-loglevel','error','-y','-i',w,'-ac','1','-b:a','32k','-f','mp3',f+'.part'],check=True)
        os.replace(f+'.part',f); os.remove(w)
    except Exception as e: return f'{i} {e}'
if __name__=='__main__':
    new=json.load(open('/home/user/tts/plan.json'))['new']
    todo=[(i,t) for i,t in new.items() if not os.path.exists(path(i))]
    t0=time.time(); print('todo',len(todo),flush=True)
    with Pool(4,initializer=init) as p:
        for n,err in enumerate(p.imap_unordered(one,todo,chunksize=4),1):
            if err: print('ERR',err,flush=True)
            if n%200==0: print(n,round((time.time()-t0)/60,1),'min',flush=True)
    print('done',flush=True)

import json,glob,os,re,unicodedata
from faster_whisper import WhisperModel
m=WhisperModel('small',device='cpu',compute_type='int8',download_root='/cache')
L=json.load(open('/w/lines.json'))
def n(t): t=unicodedata.normalize('NFKD',t.lower()); t=''.join(c for c in t if c.isalnum() or c==' '); return t.split()
import difflib
rs=[]
import sys
for h,v in L.items():
  if len(sys.argv)>1 and h not in sys.argv[1:]: continue
  seg,_=m.transcribe(f'/o/{h}.ogg',language='pt',beam_size=3)
  got=' '.join(s.text for s in seg)
  r=difflib.SequenceMatcher(None,n(v['x']),n(got)).ratio()
  rs.append(r); print(f'{r:.2f}',h,v['s'],'|',got.strip(),flush=True)
print('MEDIA',sum(rs)/len(rs))

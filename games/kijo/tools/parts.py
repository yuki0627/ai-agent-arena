# 奥行きAIを配布用に分け（畳み込みは半精度に）、public/solo/depth-worker.js の大きさと目印を書き換える
# 使い方: q.py が作った dq.onnx のあるフォルダで  python <このファイル>
import onnx,numpy as np,hashlib,os,math,re
from onnx import numpy_helper as nh, helper as he
m=onnx.load('dq.onnx');new=[];keep=[]
for i in m.graph.initializer:
    if i.data_type==1 and np.prod(i.dims)>2000:
        keep.append(nh.from_array(nh.to_array(i).astype('f2'),i.name+'_f16'));new.append(he.make_node('Cast',[i.name+'_f16'],[i.name],to=1))
    else:keep.append(i)
del m.graph.initializer[:];m.graph.initializer.extend(keep);ns=new+list(m.graph.node);del m.graph.node[:];m.graph.node.extend(ns);onnx.save(m,'d8.onnx')
b=open('d8.onnx','rb').read();P=math.ceil(len(b)/2);K=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../public/solo/');h=hashlib.md5(b).hexdigest()[:8]
for i in range(2):open(K+f'depth{i}.bin','wb').write(b[i*P:(i+1)*P])
NZ=os.path.getsize(K+'ort.bin');A,B=P,len(b)-P;s=open(K+'depth-worker.js').read()
s=re.sub(r"KEY='kijo-ai-\w+',FILES=.*?,TOT=[\d+]+;",f"KEY='kijo-ai-{h}',FILES=[['depth0.bin',{A}],['depth1.bin',{B}],['ort.bin',{NZ}]],TOT={A}+{B}+{NZ};",s);s=re.sub(r"\?v=\w+",f'?v={h}',s)
open(K+'depth-worker.js','w').write(s);print((len(b)+NZ)/1e6)

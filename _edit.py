import io,sys
def sub(path, old, new, count=1):
    s=open(path,encoding='utf-8',newline='').read()
    crlf='\r\n' in s
    s=s.replace('\r\n','\n')
    assert s.count(old)>=1, (path,old[:80])
    if count==1: assert s.count(old)==1, (path,'multi',old[:80])
    s=s.replace(old,new) if count==0 else s.replace(old,new,count)
    if crlf: s=s.replace('\n','\r\n')
    open(path,'w',encoding='utf-8',newline='').write(s)

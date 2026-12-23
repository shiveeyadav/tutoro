# Classroom whiteboard sync + matching quiz: python3 tools/room-ui-test.py (server :3911 with SEED_DEMO=1)
from playwright.sync_api import sync_playwright
import json, urllib.request, time
U='http://localhost:3911'
def api(p, body=None, tok=None, method=None):
    r=urllib.request.Request(U+'/api/'+p, data=json.dumps(body).encode() if body is not None else None, method=method or ('POST' if body is not None else 'GET'), headers={'Content-Type':'application/json', **({'Authorization':'Bearer '+tok} if tok else {})})
    try: return json.load(urllib.request.urlopen(r))
    except urllib.error.HTTPError as e: return {'status': e.code, **json.load(e)}
sfx=str(int(time.time())%100000)
te=api('register',{'email':str('rt'+sfx)+'@x.io','name':'rt'+sfx,'password':'secret1'})['token']; st=api('register',{'email':str('rs'+sfx)+'@x.io','name':'rs'+sfx,'password':'secret1'})['token']; out=api('register',{'email':str('ro'+sfx)+'@x.io','name':'ro'+sfx,'password':'secret1'})['token']
av={str(d):list(range(0,48)) for d in range(7)}; api('me/tutor',{'subjects':['English'],'price':10,'trial':0,'availability':av},te,'PUT')
slot=[x for x in api('tutors/rt'+sfx+'/slots?minutes=25')['slots'] if x>time.time()*1000+3*3600e3][0]
les=api('lessons',{'tutor':'rt'+sfx,'start':slot,'trial':True},st)['lesson']; room=les['room']
print('outsider blocked', api('room/'+room,None,out).get('status')==403)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox'])
    pages=[]
    for tok,vp in [(st,{'width':1360,'height':900}),(te,{'width':390,'height':844})]:
        pg=b.new_page(viewport=vp); pg.route('**/fonts.g*/**',lambda r:r.abort()); pg.route('**meet.jit.si**',lambda r:r.abort())
        errs=[]; pg.on('pageerror',lambda e,errs=errs:errs.append(str(e))); pg.goto(U); pg.evaluate(f"localStorage.setItem('tt_token','{tok}')"); pg.goto(U+'/room/'+room); pg.wait_for_selector('#wb'); pages.append((pg,errs))
    s1=pages[0][0]; box=s1.locator('#wb').bounding_box()
    s1.mouse.move(box['x']+40,box['y']+40); s1.mouse.down(); s1.mouse.move(box['x']+300,box['y']+200,steps=15); s1.mouse.up()
    s1.click('[data-rt="chat"]'); s1.fill('#rct','hello teacher'); s1.click('#rcf button')
    time.sleep(3.5); t1=pages[1][0]
    ink=t1.evaluate("(()=>{const c=document.querySelector('#wb'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;for(let i=0;i<d.length;i+=4)if(d[i]<100)n++;return n})()")
    t1.click('[data-rt="chat"]'); time.sleep(.3); chat=t1.text_content('#rmsgs')
    print('stroke reached tutor', ink>50, 'chat reached tutor', 'hello teacher' in chat)
    t1.screenshot(path='/tmp/room_phone.png'); s1.screenshot(path='/tmp/room_desk.png')
    q=b.new_page(viewport={'width':1280,'height':800}); q.route('**/fonts.g*/**',lambda r:r.abort()); q.goto(U); q.click('#quiz')
    for v in ['English','conversation','beginner','20','evening']: q.click(f'.qopt[data-v="{v}"]')
    q.wait_for_selector('.tcard'); print('quiz -> matches', q.url.split('?')[1], q.locator('[data-time="evening"].on').count()==1, q.locator('.tcard').count())
    print('errors', [e for _,e in pages])
    b.close()

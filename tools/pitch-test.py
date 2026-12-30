# Teach-on-Tutoro page for visitors + founding banner: python3 tools/pitch-test.py (server :3911, SEED_DEMO=1)
from playwright.sync_api import sync_playwright
import time
U='http://localhost:3911'; F=[]
def ok(c,m):
    print(('PASS ' if c else 'FAIL ')+m)
    if not c: F.append(m)
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/google-chrome'); errs=[]
    for w,h in [(1280,900),(390,844)]:
        pg=b.new_page(viewport={'width':w,'height':h}); pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.route('**/*',lambda r: r.abort() if 'saintmichael-apps' in r.request.url or 'fonts.g' in r.request.url else r.continue_())
        pg.goto(U+'/'); pg.wait_for_selector('#ht .tcard, #ht .tc, #ht > *'); time.sleep(.6)
        ok(pg.locator('.founding').count()==1, f'home {w}: founding banner with only sample tutors')
        pg.goto(U+'/tutors'); pg.wait_for_function("document.querySelector('#tl') && !/Loading/.test(document.querySelector('#tl').innerText) && document.querySelector('#tl').innerText.length>20"); ok('sample profiles' in pg.inner_text('#view'), f'tutors {w}: sample note')
        pg.goto(U+'/teach'); time.sleep(.6); t=pg.inner_text('#view')
        ok('Teach on Tutoro' in t and '85%' in t and pg.locator('#ap').count()==0, f'teach {w}: public pitch page (85% kept), no login wall')
        ok(pg.evaluate('document.documentElement.scrollWidth')<=w+1, f'teach {w}: no sideways scroll')
        pg.screenshot(path=f'/tmp/pitch{w}.png')
        pg.click('#pgo'); pg.wait_for_selector('#ap')
        u='tut%d'%int(time.time()*1000%1e7)
        pg.fill('#ad','Test Tutor'); pg.fill('#ae',u+'@example.com'); pg.fill('#au',u); pg.fill('#ap','secret123'); pg.click('#reg')
        pg.wait_for_function("location.pathname=='/teach'"); time.sleep(.6)
        ok('Become a tutor' in pg.inner_text('#view') and pg.locator('#view form, #view input').count()>3, f'signup {w}: lands on the tutor profile form')
        pg.close()
    ok(not errs, f'no page errors {errs}')
    b.close()
print(len(F),'failed')

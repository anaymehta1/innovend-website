# usage: python3 -I mkeml.py contacts.csv outdir  (run from dir holding tmpl.py, machine_light.jpg)
import csv, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tmpl
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
ADDR = os.environ["IV_ADDR"]
here = os.path.dirname(os.path.abspath(__file__))
img = open(os.path.join(here, 'machine_light.jpg'), 'rb').read()
src, out = sys.argv[1], sys.argv[2]; os.makedirs(out, exist_ok=True)
for i, r in enumerate(csv.DictReader(open(src))):
    f = dict(first=r['first'], facility=r['facility'], spot=r['spot'], people=r['people'], waitline=r['waitline'])
    t = r['token']
    m = EmailMessage()
    m['From'] = 'Anay Mehta <anay.mehta@innovend.net>'
    m['To'] = r['email']
    m['Subject'] = tmpl.subject(f)
    m['Date'] = formatdate(localtime=True)
    m['Message-ID'] = make_msgid(domain='innovend.net')
    m['List-Unsubscribe'] = f'<https://innovend.net/u/{t}>, <mailto:anay.mehta@innovend.net?subject=unsubscribe>'
    m.set_content(tmpl.text(f, t).replace('__ADDRESS__', ADDR))
    m.add_alternative(tmpl.render(f, token=t).replace('__ADDRESS__', ADDR), subtype='html')
    m.get_payload()[1].add_related(img, 'image', 'jpeg', cid='<att0>', filename='machine.jpg', disposition='inline')
    open(os.path.join(out, f"{i:03d}_{t}.eml"), 'wb').write(bytes(m))
    print(i, t, r['email'])

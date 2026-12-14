import html
def render(f, proof=False, token="SAMPLE", img_src="cid:att0"):
    hl = (lambda s: f'<span style="background:#fff3a3">{s}</span>') if proof else (lambda s: s)
    first, fac, spot, waitline = f["first"], f["facility"], f["spot"], f["waitline"]
    base="https://innovend.net"
    banner = ('<tr><td style="background:#fff3a3;padding:10px 24px;font:13px Arial,Helvetica,sans-serif;color:#5b4a00">'
              'PROOF for Anay. Yellow text changes for every facility. Buttons point to the tracking links the website thread is building, so they will not work until that deploys.</td></tr>') if proof else ''
    return f"""<!DOCTYPE html><html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>InnoVend</title></head>
<body style="margin:0;padding:0;background:#ffffff">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">A local vending machine for your {html.escape(spot)}, set up and stocked by us. 45-day trial.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #e5e9f0">
{banner}
<tr><td style="background:#ffffff;padding:20px 28px 14px;border-top:4px solid #0891b2;border-bottom:1px solid #eef1f5"><a href="{base}/?r={token}" style="text-decoration:none;font:bold 22px Arial,Helvetica,sans-serif;color:#0b1730">Inno<span style="color:#0891b2">Vend</span></a>
<span style="font:13px Arial,Helvetica,sans-serif;color:#6b7280;padding-left:8px">Local vending, North Potomac MD</span></td></tr>
<tr><td style="padding:28px 28px 8px;font:16px/1.6 Arial,Helvetica,sans-serif;color:#1f2937">
<p style="margin:0 0 16px">{("Hi " + hl(first) + ",") if first else "Hello,"}</p>
<p style="margin:0 0 16px">{hl(waitline)} I'd like to give them something to enjoy while they're there, at no cost to {hl(fac)}.</p>
<p style="margin:0 0 16px">I'm Anay Mehta, owner of InnoVend, a local vending company in North Potomac. We place a modern touchscreen machine with cold drinks and snacks in your {hl(spot)}, and we do all the work: delivery, setup, stocking, cleaning and repairs. You just provide an outlet, WiFi and a few square feet.</p>
</td></tr>
<tr><td align="center" style="padding:4px 28px 8px"><img src="{img_src}" width="400" alt="Example of a modern touchscreen vending machine" style="display:block;width:100%;max-width:400px;height:auto;border:0;border-radius:10px"></td></tr>
<tr><td style="padding:12px 28px 4px;font:16px/1.6 Arial,Helvetica,sans-serif;color:#1f2937">
<table role="presentation" cellpadding="0" cellspacing="0" style="font:15px/1.5 Arial,Helvetica,sans-serif;color:#1f2937">
<tr><td valign="top" style="color:#0891b2;font-weight:bold;padding:4px 10px 4px 0">&#10003;</td><td style="padding:4px 0"><b>A free perk your {hl(f['people'])} will notice</b>, right where they wait</td></tr>
<tr><td valign="top" style="color:#0891b2;font-weight:bold;padding:4px 10px 4px 0">&#10003;</td><td style="padding:4px 0"><b>Zero work for your team.</b> We handle everything and work around your schedule.</td></tr>
<tr><td valign="top" style="color:#0891b2;font-weight:bold;padding:4px 10px 4px 0">&#10003;</td><td style="padding:4px 0"><b>Card, tap and phone pay</b>, and we respond to any issue within 3 business days</td></tr>
<tr><td valign="top" style="color:#0891b2;font-weight:bold;padding:4px 10px 4px 0">&#10003;</td><td style="padding:4px 0"><b>Free 45-day trial.</b> If it isn't the right fit, we come take it back.</td></tr>
</table></td></tr>
<tr><td align="center" style="padding:22px 28px 6px">
<!--[if mso]><v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="{base}/i/{token}" style="height:50px;v-text-anchor:middle;width:280px;" arcsize="16%" stroke="f" fillcolor="#0891b2"><w:anchorlock/><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:17px;font-weight:bold;">Yes, I'm interested &rarr;</center></v:roundrect><![endif]-->
<!--[if !mso]><!-- --><table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" bgcolor="#0891b2" style="border-radius:8px">
<a href="{base}/i/{token}" style="display:inline-block;padding:15px 34px;font:bold 17px Arial,Helvetica,sans-serif;color:#ffffff;text-decoration:none;border-radius:8px">Yes, I'm interested &rarr;</a></td></tr></table><!--<![endif]-->
<p style="margin:10px 0 0;font:13px Arial,Helvetica,sans-serif;color:#6b7280">One click, no forms. I'll reach out personally.</p></td></tr>
<tr><td style="padding:18px 28px 8px;font:16px/1.6 Arial,Helvetica,sans-serif;color:#1f2937">
<p style="margin:0 0 16px">Or just reply: would a quick 10-minute look at your {hl(spot)} next week work for you?</p>
<p style="margin:0">Thanks,<br><b>Anay Mehta</b><br>Owner, InnoVend LLC<br>
<a href="mailto:anay.mehta@innovend.net" style="color:#0891b2;text-decoration:none">anay.mehta@innovend.net</a></p>
</td></tr>
<tr><td style="padding:22px 28px 26px;font:12px/1.5 Arial,Helvetica,sans-serif;color:#9ca3af;border-top:1px solid #eef1f5">
InnoVend LLC &middot; __ADDRESS__<br>
You're getting this one note because {html.escape(fac) if not proof else hl(fac)} looks like a good fit for a machine. Not interested? <a href="{base}/u/{token}" style="color:#9ca3af">Unsubscribe in one click</a> and we won't email again.
<br><br><a href="{base}/?r={token}" style="font:bold 13px Arial,Helvetica,sans-serif;color:#0891b2;text-decoration:none">innovend.net</a>
<img src="{base}/o/{token}.gif" width="1" height="1" alt="" style="display:block;border:0">
</td></tr>
</table></td></tr></table></body></html>"""

SAMPLE = dict(first="[First name]", facility="Fitzgerald Lakeforest Subaru", spot="service lounge", people="customers",
    waitline="Your service customers at Fitzgerald Lakeforest Subaru often wait an hour or more for their cars.")


def subject(f):
    return f"{f['first']}, a vending machine for {f['facility']}?" if f['first'] else f"Vending machine for {f['facility']}?"

def text(f, token):
    b="https://innovend.net"
    hi=f"Hi {f['first']}," if f['first'] else "Hello,"
    return f"""{hi}

{f['waitline']} I'd like to give them something to enjoy while they're there, at no cost to {f['facility']}.

I'm Anay Mehta, owner of InnoVend, a local vending company in North Potomac. We place a modern touchscreen machine with cold drinks and snacks in your {f['spot']}, and we do all the work: delivery, setup, stocking, cleaning and repairs. You just provide an outlet, WiFi and a few square feet.

- A perk your {f['people']} will notice, right where they wait
- Zero work for your team
- Card, tap and phone pay, and we respond to any issue within 3 business days
- 45-day trial. If it isn't the right fit, we come take it back.

Interested? One click: {b}/i/{token}
Or just reply: would a quick 10-minute look at your {f['spot']} next week work for you?

Thanks,
Anay Mehta
Owner, InnoVend LLC
anay.mehta@innovend.net
innovend.net

InnoVend LLC, __ADDRESS__
Not interested? Unsubscribe: {b}/u/{token}
"""

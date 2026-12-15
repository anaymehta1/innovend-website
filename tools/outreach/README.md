Outreach send flow (runs on Anay's Mac, ~/InnoVend-outreach):
1. python3 -I tool/register.py waveN.csv [tokens]  (registers contacts in Admin > Outreach via outreachRegister; key in Mac keychain "innovend-outreach-register"; exit 2 = unsubscribed/rejected, do not send)
2. cd /tmp && IV_ADDR='<footer address>' python3 -I tool/mkeml.py waveN.csv outdir
3. Send each .eml from Apple Mail (Innovend account): open, Message > Send Again, check From, cmd+shift+D.

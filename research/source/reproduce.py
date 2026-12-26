"""Recalculate descriptive tables using Python 3 and its standard library."""
from pathlib import Path
import csv, os, statistics
os.chdir(Path(__file__).resolve().parent)
def read(name):
 with open(name+'.csv',encoding='utf-8-sig') as f: return list(csv.DictReader(f))
def write(name,rows):
 with open(name+'.csv','w',encoding='utf-8-sig',newline='') as f:
  w=csv.DictWriter(f,fieldnames=list(rows[0]));w.writeheader()
  for row in rows:w.writerow({k:round(v,7) if isinstance(v,float) else v for k,v in row.items()})
data=read('inputs')
out=[]
for r in data:
 i=r['id']
 n,w,z,h,d,t,e,a,c,p,y=[float(r[k]) if r[k] else None for k in 'fans old_W new_W hours_period use_factor INR_per_kWh kWh_period INR_period capital_INR printed_payback periods_per_year'.split()]
 py=p/(12 if r['pb_unit']=='m' else 1)
 pb=c/(a*y)
 kw=n*(w-z)/1000
 ek=(float(r['table_kW_override'])*h if r['table_kW_override'] else kw*h*d) if h else None
 # A separate nameplate scenario uses the unrounded watt difference.
 direct=kw*h*d if h else None
 eng=c/(direct*t*y) if h else None
 ann=a*y
 npv=sum(ann/(1.08**j) for j in range(1,11))-c
 out.append(dict(id=i,printed_y=py,calc_y=pb,gap_pct=100*(pb/py-1),table_kWh=ek,table_gap_pct=100*(ek/e-1) if h else None,direct_kWh=direct,direct_y=eng,min_effective_hours_y_7=c/(7*t*kw),min_INR_y_7=c/7,down25_y=pb/.75,up25_y=pb/1.25,NPV10at8_INR=npv,NPV10at8_down25_INR=(npv+c)*.75-c))
write('results',out)
def stats(rows,t):
 return dict(screen_y=t,n=len(rows),printed=sum(r['printed_y']<=t for r in rows),base=sum(r['calc_y']<=t for r in rows),down25=sum(r['down25_y']<=t for r in rows),up25=sum(r['up25_y']<=t for r in rows),switch_down=sum(r['calc_y']<=t<r['down25_y'] for r in rows),switch_up=sum(r['up25_y']<=t<r['calc_y'] for r in rows))
write('sensitivity',[stats(out,t) for t in (3,5,7,8,10,15,20)])
for i,r in enumerate(out):print(r['id'],*(round(v,3) if v is not None else '-' for v in list(r.values())[1:]))
print('Median',statistics.median(x['calc_y'] for x in out))
print('Shared issuer sensitivity',stats([r for r in out if r['id'] not in ['F06','F08','F11']],7))
print('exclude indirect',stats([r for r in out if r['id'] not in ['F02','F04','F09','F12']],7))

# F05 executive summary, original option numbers. Test single-year gross returns
# against discounted benefits and energy under alternative capital limits.
from collections import namedtuple
Option=namedtuple('Option','i group k a c')
opts=[Option(int(r['item']),r['type'],int(r['kWh_year'] or 0),int(r['INR_year']),int(r['cost_INR'])) for r in read('portfolio')]
print('25-item sums',sum(o.k for o in opts),sum(o.a for o in opts),sum(o.c for o in opts))
pf=sum(1/(1.08)**j for j in range(1,11))
port=[]
def solve(limit,maximum,include25):
 pool=[o for o in opts if (include25 or o.i!=25) and o.c<=limit]
 def metrics(items):
  cash=sum(o.a for o in items)
  cap=sum(o.c for o in items)
  kwh=sum(o.k for o in items)
  return cap,cash,kwh,pf*cash-cap
 def feasible(start,items,left):
  yield items
  if len(items)>=maximum:return
  for j in range(start,len(pool)):
   opt=pool[j]
   if opt.c<=left:yield from feasible(j+1,items+[opt],left-opt.c)
 greedy=[]
 for opt in sorted(pool,key=lambda o:(o.c/o.a if o.a else float('inf'),o.i)):
  if len(greedy)<maximum and metrics(greedy)[0]+opt.c<=limit:greedy.append(opt)
 answers={'payback_first':greedy}
 count=0
 for items in feasible(0,[],limit):
  count+=1
  for name,col in [('gross',1),('energy',2),('NPV',3)]:
   if name=='energy' and include25:continue
   if name not in answers or (metrics(items)[col],-metrics(items)[0])>(metrics(answers[name])[col],-metrics(answers[name])[0]):answers[name]=items
 for method,x in answers.items():
  cap,cash,kwh,value=metrics(x)
  port.append(dict(limit_INR=limit,max_items=maximum,include25=include25,feasible=count,method=method,items=' '.join(str(i) for i in sorted(o.i for o in x)),capital_INR=cap,gross_INR_y=cash,kWh_y_known=kwh,NPV_INR=value))
for b in [100000,200000,300000]:
 for m in [4,24]:solve(b,m,False)
solve(200000,4,True)
write('portfolios',port)
port=[]
solve(166800,4,False)
opts0=opts.copy()
for factor in (.75,.5,0):
 opts=[o._replace(k=o.k*factor,a=o.a*factor) if o.i==14 else o for o in opts0]
 solve(200000,4,False)
 for r in port[-4:]:r['case']='item14 x '+str(factor)
for r in port[:4]:r['case']='matched budget'
write('challenge',port)

# Additional calculations. The figures below are scenarios, not measured outcomes.
checks=[]
def note(group,key,val,unit):
 checks.append(dict(source=group,metric=key,amount=val,unit=unit))
threshold=(7089+3563-1018+18400/pf)/19805
note('F05','item14 crossover',threshold,'fraction of printed saving')
note('F05','item14 crossover physical',(7089+3563-1018+18400/pf)/(44*.068*9.98),'h/year')
note('F05','item14 crossover scaling',threshold*663,'h/year')
note('F05','extra cost',199600-166800,'INR')
note('F05','extra annual benefit',199701-182755,'INR/year')
note('F05','extra NPV',(199701-182755)*pf-32800,'INR')
note('F05','summary fans',sum(x.k for x in opts0 if x.group=='fan'),'kWh/year')
note('F05','narrative fans',48287-22366,'kWh/year')
note('F05','perfect information at equal odds of 50 and 100 percent',.5*(18400-(.5*19805+1018-7089-3563)*pf),'INR')
for cap in (60000,90000):
 note('F10',str(cap)+' payback',cap/11340,'years')
 note('F10',str(cap)+' NPV',pf*11340-cap,'INR')
note('F10','minimum salvage per old unit for 7 years',(90000-7*11340)/30,'INR')
note('F10','minimum salvage per old unit for NPV >=0',(90000-pf*11340)/30,'INR')
note('F01','annual saving decline to 7y',1-579000/(7*94297),'fraction')
note('F02','baseline',343*60*3000/1000,'kWh/year')
note('F02','replacement',343*28*3000/1000,'kWh/year')
note('F04','summary rounded money',1404000/86000,'years')
note('F12','implied hours',10998/(130*.047),'hours/year')
bills=[862,1006,1006,691,691,691,691,916,916,920,916,916]
note('Simdega T5','baseline',sum(bills),'kWh/year')
note('Simdega T10','forecast',11.914*2250,'kWh/year')
note('Simdega T5 T10','upper bound for common run time',sum(bills)/11.914,'hours/year')
for label,e,cost in [('LED',5128,33000),('sensors',17091*.24,165000),('both',5128+11963*.24,198000),('sensors after LED',11963*.24,165000)]:
 note('Dera Bassi',label+' payback',cost/(e*6.46),'years')
 note('Dera Bassi',label+' NPV',pf*e*6.46-cost,'INR')
note('Dera Bassi','overlap',5128*.24,'kWh/year')
note('Dera Bassi','sensor rate required after LED',165000/(11963*6.46*7),'fraction')
note('IIT Roorkee','water balance',4598687-3296805,'m3/24 months')
note('IIT Roorkee','balance share',1-3296805/4598687,'fraction')
note('IIT Roorkee','rounded rate applied to volume',.28*4598687,'m3/24 months')
note('Barkatullah','ground floor ramps missing',23/29,'fraction inspected')
note('Barkatullah','unspent share of first recurring instalment',5.27/7,'fraction')
write('case_checks',checks)
assert len(out)==13 and sum(abs(r['gap_pct'])<=5 for r in out)==10
assert [x['id'] for x in out if x['calc_y']<=7<x['down25_y']]==['F01','F10']
assert sum(x.c for x in opts0)==2443783 and sum(x.a for x in opts0)==597256 and sum(x.k for x in opts0)==51739
assert port[0]['items']==port[3]['items'] and port[11]['items']=='1 2 13 17'
assert 0.6248<threshold<0.625

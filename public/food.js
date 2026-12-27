// Built-in food table + a small parser: "2 idli, 1 bowl sambar, 100g paneer" -> protein / fibre / kcal.
// Each row:  names (/ separated) ; serving unit ; serving weight in grams ; kcal ; protein g ; fibre g   (per ONE serving)
// Values are typical averages (IFCT / USDA), good enough for daily tracking, not lab-exact.
import { MORE } from './nutrition.js';

const RAW = `
idli;pc;40;58;2;0.6
mini idli;pc;15;22;0.8;0.2
dosa/dose;pc;80;130;3;1
masala dosa;pc;250;380;7;3.5
set dosa;pc;60;110;3;0.8
rava dosa;pc;80;140;3;1
uttapam/uthappam;pc;120;180;5;2
medu vada/vada/vadai;pc;50;140;4;1.5
upma;bowl;200;230;5;3
poha/avalakki/aval/pohe;bowl;200;260;5;3
pongal;bowl;200;280;7;2
khichdi/khichri;bowl;250;270;10;4
sambar/sambhar;katori;150;80;4;3
rasam;katori;150;40;1.5;1
coconut chutney/chutney;tbsp;30;55;1;1.3
paratha/parota/parotta;pc;80;260;6;3
aloo paratha;pc;120;300;6;3.5
paneer paratha;pc;130;330;10;3
chapati/roti/phulka/chapathi/fulka;pc;40;100;3.2;2.7
naan;pc;90;260;8;2
puri/poori;pc;35;120;2;1
dhokla;pc;40;75;3;1
thepla;pc;45;120;3;2
ragi roti;pc;60;150;3.5;3
jowar roti/jolada rotti;pc;50;125;3.5;2.5
bajra roti;pc;50;130;3.5;2.5
ragi mudde/ragi ball;pc;150;210;4;3
rice/white rice/steamed rice/plain rice;katori;150;195;4;0.5
brown rice;katori;150;165;3.8;2.7
jeera rice;katori;150;230;4;1
curd rice/thayir sadam;katori;200;220;6;0.5
lemon rice;katori;150;230;4;1.5
fried rice;plate;250;420;9;2.5
chicken biryani/biryani;plate;300;480;22;2.5
veg biryani;plate;300;400;9;5
pulao;katori;150;230;5;2
quinoa;cup;185;222;8;5.2
dal/daal/dhal/toor dal/moong dal/dal tadka/dal fry/lentils/masoor dal/urad dal/chana dal/arhar dal/sambar dal/dal palak/dal soup;katori;150;160;8.5;3.5
rajma;katori;150;190;10;6
chole/chana masala/chickpea curry;katori;150;230;10;8
boiled chana/chickpeas/kabuli chana/kala chana/black chana/sundal;g;100;164;8.9;7.6
roasted chana;g;30;110;6;5;40
sprouts/sprouted moong;g;100;60;5;3
soya chunks/soy chunks/nutrela;g;30;104;15.5;4;40
tofu;g;100;120;13;1
paneer/cottage cheese;g;100;265;18;0
paneer butter masala/paneer curry/paneer masala;katori;150;330;13;2
palak paneer;katori;150;260;11;3
tandoori paneer/paneer tikka;g;100;230;16;1
egg/eggs/boiled egg/fried egg;pc;50;72;6.3;0
egg white/egg whites;pc;33;17;3.6;0
omelette/omelet;pc;120;190;13;0
egg bhurji/scrambled egg;pc;120;190;12;0.5
chicken breast/grilled chicken;g;100;165;31;0
chicken curry/chicken gravy;katori;150;230;20;1
chicken tikka/tandoori chicken;g;100;170;24;0.5
chicken;g;100;190;27;0
fish curry;katori;150;190;20;0.5
fish fry/grilled fish/fish;g;100;150;22;0
prawn/prawns/shrimp;g;100;100;20;0
mutton curry/mutton;katori;150;250;20;1
whey/whey protein/protein shake/protein powder/casein/isolate;scoop;30;120;24;0
protein bar;pc;60;220;20;5
milk;glass;250;150;8;0
curd/yogurt/yoghurt/dahi;katori;150;90;4.5;0
greek yogurt/greek yoghurt;katori;150;100;15;0
buttermilk/chaas/majjige;glass;250;40;2;0
lassi;glass;250;180;7;0
cheese;slice;20;70;4.5;0
peanut butter;tbsp;16;95;4;1
peanuts/groundnut;g;30;170;7.7;2.5;40
almond/almonds/badam;pc;1.2;7;0.25;0.15
walnut/walnuts;pc;4;26;0.6;0.3
cashew/cashews/kaju;pc;1.5;8.5;0.27;0.05
dates/khajur;pc;8;23;0.2;0.6
raisins/kishmish;tbsp;10;30;0.3;0.2
chia seeds/chia;tbsp;12;58;2;4.1
flax seeds/flaxseed/alsi;tbsp;10;53;1.8;2.7
pumpkin seeds;tbsp;10;56;3;0.6
oats/oatmeal/porridge;g;40;156;6.8;4.2;45
muesli;g;40;150;4;3.5;50
cornflakes;g;30;110;2;0.5;30
bread/brown bread/whole wheat bread;slice;30;80;3.5;2
white bread;slice;30;75;2.5;0.8
sandwich;pc;150;250;8;3.5
apple;pc;180;95;0.5;4.4
banana;pc;120;105;1.3;3
orange/mosambi/sweet lime;pc;130;62;1.2;3.1
guava/amrood;pc;100;68;2.6;5.4
papaya;bowl;150;65;0.7;2.5
mango;cup;165;100;1.4;2.6
pomegranate/anar;g;100;83;1.7;4
watermelon;bowl;150;45;0.9;0.6
muskmelon/melon/cantaloupe/kharbuja;bowl;150;50;1.2;1.4
grapes;g;100;69;0.7;0.9
pear;pc;180;100;0.6;5.5
kiwi;pc;70;42;0.8;2.1
strawberry/strawberries/berries/blueberry;g;100;40;0.8;2.5
pineapple;g;100;50;0.5;1.4
chikoo/sapota;pc;100;83;0.4;5.3
coconut;g;30;106;1;2.7
salad/cucumber tomato salad;bowl;100;25;1;2
cucumber;g;100;15;0.7;0.5
tomato;pc;100;18;0.9;1.2
carrot;pc;60;25;0.6;1.7
beetroot;g;100;43;1.6;2.8
broccoli;g;100;35;2.8;2.6
spinach/palak;g;100;25;3;2.4
cabbage;g;100;25;1.3;2.5
cauliflower/gobi/phool gobi/hoovukosu;katori;150;120;3;3.5
bhindi/okra/ladies finger/bendekai/vendakkai;katori;120;95;2;3.5
brinjal/baingan/eggplant/badnekai/kathirikai;katori;150;120;2.5;4
beans poriyal/green beans/beans;katori;120;80;2.5;4
mixed veg/mixed vegetable/veg curry/sabzi/sabji/vegetable curry;katori;150;120;3;4
aloo sabzi/potato curry/aloo;katori;150;190;3;3
green peas/peas/matar;g;100;81;5.4;5.7
sweet potato;pc;130;112;2;3.8
potato;pc;150;130;2.9;2.7
corn/sweet corn;g;100;96;3.4;2.4
pasta/spaghetti/penne/fusilli;bowl;200;316;11.6;3.6
noodles/maggi/instant noodles;pc;70;310;7;2
pizza;slice;100;270;12;2
burger;pc;250;450;22;3
samosa;pc;100;260;4;2.5
pakora/bhajji/bajji/pakoda;pc;25;70;1.5;0.8
biscuit/cookie;pc;10;45;0.6;0.2
chips;g;30;160;2;1
dark chocolate;g;20;110;1.5;2
chocolate;g;20;105;1.4;0.6
ice cream;scoop;70;140;2.4;0.4
gulab jamun;pc;40;150;2;0.2
laddu/ladoo;pc;40;180;3;1
jalebi;pc;30;120;0.8;0.1
coffee/filter coffee/milk coffee;cup;150;60;2;0
black coffee;cup;150;5;0.3;0
tea/chai;cup;150;60;1.5;0
green tea/black tea;cup;150;2;0;0
coconut water;glass;250;46;1.7;2.6
juice/orange juice/fruit juice;glass;250;110;1.7;0.5
cola/coke/pepsi/thums up/sprite/soft drink/cool drink/soda;glass;330;140;0;0
ghee;tsp;5;45;0;0
butter;tsp;5;36;0;0
oil;tsp;5;45;0;0
sugar;tsp;4;16;0;0
honey;tsp;7;21;0;0
onion/pyaz/eerulli;g;100;40;1.1;1.7
capsicum/bell pepper/shimla mirch/green pepper;g;100;22;1;2
bottle gourd/lauki/sorakaya/dudhi/sorekai;katori;150;70;1.5;2
ridge gourd/turai/peerkangai/beerakaya/heerekai;katori;150;70;1.5;2.5
bitter gourd/karela/pavakkai/hagalakai;katori;100;60;2;3
pumpkin/kaddu/parangikai/kumbalakai;katori;150;70;1.5;1.5
drumstick/moringa/murungakai/nuggekai;g;100;37;2.1;3.2
raw banana/plantain/kachha kela/vazhakkai;katori;150;150;2;4
cluster beans/gavar/guar/gorikai;katori;120;90;3;4
snake gourd/padwal/pudalangai;katori;150;60;1.5;2.5
ash gourd/petha/winter melon;g;100;13;0.4;0.5
tindora/ivy gourd/kundru/tondekai/kovakkai;katori;120;80;1.5;3
radish/mooli/muli;g;100;16;0.7;1.6
turnip/shalgam;g;100;28;0.9;1.8
zucchini/courgette;g;100;17;1.2;1
mushroom/mushrooms;g;100;28;3;1
mushroom masala;katori;150;150;5;2
lettuce/iceberg;g;100;15;1.4;1.3
kale;g;100;49;4.3;3.6
methi/fenugreek leaves/menthya soppu;g;100;49;4.4;4.9
coriander leaves/cilantro/kothamalli;g;50;12;1;1.4
mint/pudina;g;50;22;1.6;4
amaranth/thotakura/cheera/chaulai/dantina soppu;katori;100;40;3;3
keerai/greens/saag/leafy greens/soppu;katori;100;60;3;3
sarson saag;katori;150;150;6;5
spring onion/green onion;g;100;32;1.8;2.6
yam/suran/senai kizhangu;g;100;118;1.5;4.1
colocasia/arbi/taro/seppankizhangu;katori;150;170;2.5;5
baby corn;g;100;26;2.5;2.5
avocado;g;100;160;2;6.7
celery;g;100;14;0.7;1.6
asparagus;g;100;20;2.2;2.1
brussels sprouts;g;100;43;3.4;3.8
cabbage sabzi/cabbage poriyal/cabbage thoran/patta gobi;katori;120;85;2;3
aloo gobi;katori;150;170;4;4
baingan bharta/brinjal masala;katori;150;140;3;5
matar paneer;katori;150;270;12;4
vegetable soup/veg soup/tomato soup/soup;bowl;250;90;3;3
raita/cucumber raita/boondi raita;katori;100;60;3;0.3
green salad/kachumber/veg salad;bowl;100;25;1;2
steamed vegetables/boiled vegetables/stir fry veg;katori;150;80;3;4
momo/momos/dimsum/dim sum;pc;30;45;2.2;0.6;200
veg momo/veg momos/vegetable momo;pc;30;40;1.3;0.8;200
chicken momo/chicken momos;pc;32;48;3;0.4;200
paneer momo/paneer momos;pc;32;55;2.8;0.5;200
fried momo/fried momos/kothey/kothe momo;pc;35;75;2.5;0.6;200
tandoori momo/tandoori momos/afghani momo;pc;35;60;3.5;0.5;200
spring roll/veg spring roll;pc;70;180;4;2
veg manchurian/gobi manchurian/manchurian;katori;150;230;5;3
chicken manchurian;katori;150;270;16;1.5
hakka noodles/chowmein/chow mein/veg noodles;plate;250;420;11;4
schezwan rice/szechuan rice/veg fried rice;plate;250;430;9;3
chilli chicken;katori;150;280;22;1.5
chilli paneer;katori;150;320;14;2
thukpa;bowl;350;300;14;4
pani puri/golgappa/puchka/gol gappa;pc;20;35;0.5;0.4;120
bhel puri/bhel/jhal muri;plate;150;250;5;4
sev puri;pc;30;70;1.2;0.8;120
dahi puri;pc;30;60;1.5;0.5;120
pav bhaji;plate;300;500;11;7
vada pav/wada pav;pc;130;290;7;3.5
misal pav/misal;plate;300;420;14;9
samosa chaat/chaat/papdi chaat;plate;200;350;7;5
aloo tikki/aloo tikki chaat;pc;70;130;2.5;2
ragda pattice;plate;250;350;12;7
kachori/kachauri;pc;70;220;4;2.5
dabeli;pc;120;280;6;3.5
frankie/kathi roll/kati roll/wrap/egg roll;pc;180;350;14;3
shawarma;pc;220;420;22;3
falafel;pc;17;57;2.3;1.2
hummus;tbsp;15;25;1.2;1
pita/pita bread;pc;60;165;5.5;1.3
french fries/fries/finger chips;g;100;312;3.4;3.8;150
chicken nuggets/nuggets;pc;18;50;3;0.2;150
fried chicken/kfc/chicken fry;pc;100;250;20;0
chicken wings/wings;pc;40;100;8;0
chicken drumstick/chicken leg/chicken leg piece;pc;100;190;22;0
chicken burger;pc;220;430;24;2
veg burger/aloo tikki burger;pc;200;380;10;4
grilled sandwich/cheese sandwich/veg sandwich;pc;150;300;11;3
club sandwich;pc;250;500;25;3
subway/sub/veg sub;pc;230;330;18;5
taco/tacos;pc;100;210;9;3
burrito/burrito bowl;pc;250;430;18;6
sushi;pc;30;45;1.8;0.3
ramen;bowl;400;450;18;3
mac and cheese/macaroni;bowl;200;380;14;2
white sauce pasta/alfredo/creamy pasta;bowl;250;480;14;3
red sauce pasta/arrabbiata/tomato pasta;bowl;250;380;12;5
lasagna/lasagne;pc;250;400;22;3
garlic bread;slice;40;130;3;1
pancake/pancakes;pc;60;130;3.5;1
waffle/waffles;pc;75;220;6;1
french toast;slice;65;150;6;1
croissant;pc;60;230;4.5;1.5
donut/doughnut;pc;60;250;3;1
cake/pastry/cake slice;pc;100;350;4;1
brownie;pc;60;240;3;1.5
cupcake;pc;60;200;2.5;0.5
muffin;pc;100;350;5;1.5
granola/granola bar;g;40;190;4.5;3
smoothie/fruit smoothie;glass;300;200;6;4
protein smoothie/protein shake with milk;glass;300;250;25;3
cold coffee/iced coffee;glass;250;200;5;0
milkshake/shake;glass;300;350;9;0.5
banana shake;glass;300;250;9;2
hot chocolate/cocoa;cup;200;190;7;2
badam milk/almond milk drink;glass;250;180;8;0.5
soy milk/soya milk;glass;250;110;7;1.3
almond milk;glass;250;40;1;0.5
oat milk;glass;250;120;3;2
neer dosa;pc;60;80;1.5;0.5
pesarattu/moong dosa/green gram dosa;pc;90;130;6;3
ragi dosa;pc;80;110;3;2.5
benne dose/butter dosa/ghee dosa;pc;90;220;3;1
appam/aappam/palappam;pc;70;120;2;0.7
idiyappam/string hoppers/shavige/idiappam;pc;50;80;1.5;0.8
puttu;pc;100;170;3;1.5
bisi bele bath/bisibelebath/bisi bele;bowl;250;330;9;6
akki roti;pc;80;190;3;1.5
chitranna;katori;150;220;4;1.5
vangi bath/vangibath;katori;150;230;4;3
tomato bath;katori;150;220;4;2.5
kesari bath/kesari/sheera;katori;100;250;3;0.5
mysore pak;pc;40;220;2;0.5
holige/obbattu/puran poli/bobbatlu;pc;80;260;5;2
payasam/kheer/payasa/kheeru;katori;150;220;5;0.5
suji halwa/rava kesari/halwa;katori;100;270;3;0.8
gajar halwa/carrot halwa;katori;100;240;4;1.5
rasgulla/rasagulla;pc;50;110;3;0
rasmalai;pc;60;150;4;0
barfi/burfi/kaju katli/kaju barfi;pc;25;110;2;0.3
peda;pc;20;80;2;0
sandesh;pc;25;85;2.5;0
modak;pc;40;140;2;1
dal makhani/dal makhni;katori;150;240;9;5
butter chicken/murgh makhani;katori;150;350;22;2
chicken tikka masala/tikka masala;katori;150;300;22;2
kadai paneer/kadhai paneer;katori;150;310;13;3
shahi paneer;katori;150;350;12;2
malai kofta;katori;150;340;8;3
chole bhature/chhole bhature/chana bhatura;plate;300;650;17;9
bhatura/bhature;pc;100;300;6;2
kulcha/amritsari kulcha;pc;100;280;7;2
rajma chawal/rajma rice;plate;350;520;16;9
kadhi/kadhi pakora;katori;150;180;6;1
aloo matar;katori;150;180;5;4
tandoori roti/tandoor roti;pc;50;120;4;2.5
lachha paratha/laccha paratha;pc;80;270;6;2.5
missi roti;pc;60;150;6;3.5
makki di roti/makki roti;pc;80;190;4;4
litti chokha/litti;pc;120;260;7;5
sabudana khichdi/sabudana;katori;150;300;3;1
sabudana vada;pc;50;150;2;1
besan chilla/chilla/cheela/besan cheela;pc;80;130;6;2.5
moong dal chilla/moong chilla;pc;80;120;7;3
oats chilla;pc;80;120;5;3
paneer bhurji;katori;150;310;17;2
tofu bhurji;katori;150;200;14;2
egg curry/anda curry;katori;150;230;13;1.5
egg fried rice;plate;250;420;13;2
chicken fried rice;plate;250;470;20;2.5
chicken 65;katori;120;290;20;1
prawn masala/prawn curry/prawn fry;katori;150;220;20;1
mutton biryani;plate;300;560;25;2
keema/mutton keema/chicken keema;katori;150;290;22;1.5
seekh kebab;pc;60;130;9;0.5
chicken kebab/kebab/chicken seekh;pc;60;120;10;0.3
chicken soup/chicken clear soup;bowl;250;120;10;0.5
sweet corn soup/corn soup;bowl;250;110;3;1.5
mirchi bajji/mirchi bhajji/mirchi pakoda;pc;45;110;2;1.5
bonda/aloo bonda/batata vada;pc;60;140;2;1.5
pav/ladi pav/bun/dinner roll;pc;45;130;4;1.5
sambar rice/sambar sadam;bowl;250;300;9;5
rasam rice;bowl;250;250;5;2
pulihora/tamarind rice/puliyogare/puliyodarai;katori;150;230;4;1.5
idli podi/gunpowder/milagai podi;tsp;5;25;1;0.7
pickle/achar/avakaya;tsp;5;12;0.1;0.3
papad/papadum/appalam;pc;10;40;2.5;1
tomato chutney;tbsp;30;30;0.8;0.8
peanut chutney;tbsp;30;80;3;1.2
dragon fruit;g;100;60;1.2;3
lychee/litchi;g;100;66;0.8;1.3
plum/aloo bukhara;pc;65;30;0.5;0.9
peach;pc;150;60;1.4;2.3
jackfruit/halasu;g;100;95;1.7;1.5
custard apple/sitaphal/seetaphal;g;100;94;2.1;4.4
jamun/jambul/black plum;g;100;62;0.7;0.6
cherries/cherry;g;100;63;1;2.1
fig/anjeer;pc;40;30;0.3;1.2
apricot;pc;35;17;0.5;0.7
lemon/nimbu;pc;60;17;0.6;1.6
amla/gooseberry;g;100;44;0.9;4.3
trail mix/dry fruits/mixed nuts/dry fruit mix;g;30;170;5;2.5
makhana/fox nuts/lotus seeds/phool makhana;g;30;104;2.9;4.4
pistachio/pista/pistachios;g;30;170;6;3
sunflower seeds;tbsp;10;58;2;0.9
sesame seeds/til;tbsp;9;52;1.6;1.1
mozzarella/pizza cheese;g;30;85;6;0
cream/malai/fresh cream;tbsp;15;50;0.4;0
condensed milk;tbsp;20;60;1.5;0
mass gainer;scoop;100;380;20;2
plant protein/vegan protein;scoop;30;110;22;2
bacon;slice;8;43;3;0
ham;slice;28;35;5;0
sausage/chicken sausage;pc;50;150;7;0
tuna;g;100;130;28;0
salmon;g;100;208;20;0
sardine/mathi/sardines;g;100;208;25;0
pomfret/surmai/seer fish/rohu/catla/basa;g;100;120;19;0
quail egg/quail eggs;pc;9;14;1.2;0
energy bar/cereal bar/muesli bar;pc;40;160;3;2
chikki/peanut chikki/groundnut chikki;pc;25;120;3;1
khakhra;pc;20;80;2.5;1.5
murukku/chakli/chakkuli;pc;20;100;1.5;1
mixture/namkeen/bhujia/sev;g;30;160;4;1.5
popcorn;g;30;110;3.5;3.5
lemon water/nimbu pani/lemonade/lime juice;glass;250;40;0;0
jaljeera;glass;250;30;0;0
sugarcane juice/ganne ka ras;glass;250;180;0;0
energy drink/red bull;glass;250;110;0;0
beer;glass;330;150;1.5;0
wine;glass;150;125;0;0
`;

export const FOODS = RAW.trim().split('\n').map((l) => {
  const [n, u, g, k, p, f, v] = l.split(';');
  return { names: n.split('/'), u, g: +g, k: +k, p: +p, f: +f, v: +v || 0, ...MORE[n.split('/')[0]] };
});

// grams (or ml) for one of each measuring unit, used when you type a unit other than the food's own
const UNIT_G = { g: 1, gm: 1, gms: 1, gram: 1, grams: 1, kg: 1000, ml: 1, cup: 200, cups: 200, katori: 150, katoris: 150, bowl: 250, bowls: 250, glass: 250, glasses: 250, plate: 300, plates: 300, tbsp: 15, tsp: 5, scoop: 30, scoops: 30, slice: 30, slices: 30 };
const UNIT_KEY = { g: 'g', gm: 'g', gms: 'g', gram: 'g', grams: 'g', kg: 'g', ml: 'g', cup: 'cup', cups: 'cup', katori: 'katori', katoris: 'katori', bowl: 'bowl', bowls: 'bowl', glass: 'glass', glasses: 'glass', plate: 'plate', plates: 'plate', tbsp: 'tbsp', tsp: 'tsp', scoop: 'scoop', scoops: 'scoop', slice: 'slice', slices: 'slice' };
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5, quarter: 0.25, a: 1, an: 1 };
const UNITS = Object.keys(UNIT_G).sort((a, b) => b.length - a.length).join('|') + '|piece|pieces|pcs|pc|nos|no';
const QTY = new RegExp(`(?:x\\s*)?(\\d+(?:\\.\\d+)?(?:\\s*/\\s*\\d+)?|½|¼|¾)\\s*(?:x\\b)?\\s*(${UNITS})?(?![a-z])`);

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const ALIASES = FOODS.flatMap((f) => f.names.map((a) => ({ a: norm(a), f }))).sort((x, y) => y.a.length - x.a.length);

function lev(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function findFood(name) {
  const n = ' ' + norm(name).replace(/\b(boiled|fried|cooked|grilled|roasted|steamed|fresh|homemade|home made|plain|small|big|large|medium|of|some|the|my|with|and)\b/g, (w) => (w === 'plain' || w === 'boiled' || w === 'fried' ? w : ' ')).replace(/\s+/g, ' ') + ' ';
  for (const { a, f } of ALIASES) if (n.includes(' ' + a + ' ') || n.includes(' ' + a + 's ') || n.includes(' ' + a + 'es ')) return f;
  for (const { a, f } of ALIASES) if (a.length >= 3 && n.includes(a)) return f;
  const words = n.trim().split(' ').filter((w) => w.length >= 5);
  for (const w of words) for (const { a, f } of ALIASES) if (a.length >= 5 && !a.includes(' ') && lev(w, a) <= 1) return f;
  return null;
}
const r1 = (x) => Math.round(x * 10) / 10;

// Split free text into items, in either order: "2 idli", "idli 2", "75 gram paneer", "paneer 75g".
// Commas, new lines, "and", "with", or simply starting the next item all end the current one.
const TOKEN = /(\b(?:i am|i'm|i’m|i will|i'll|i’ll)\s+(?:going to |gonna )?(?:eat|eating|have|having)\b|\bfor (?:breakfast|lunch|dinner|snacks?)\b|[,;\n+&]|\.(?!\d))|(\d+(?:\.\d+)?(?:\s*\/\s*\d+)?|\.\d+|[½¼¾])|([^\s\d,;+&.½¼¾]+)/gi;
const SEP_WORDS = ['and', 'with', 'then', 'also', 'plus'];
const UNIT_WORDS = UNITS.split('|');
const FRAC = { '½': 0.5, '¼': 0.25, '¾': 0.75 };

export function splitItems(text) {
  const src = String(text || '');
  const toks = [...src.matchAll(TOKEN)].map((m) => ({ sep: !!m[1], num: m[2], word: m[3]?.toLowerCase(), i: m.index, end: m.index + m[0].length }));
  const out = [];
  let cur = null;
  const flush = () => { if (cur) out.push(cur); cur = null; };
  const item = (t) => (cur ||= { qty: '', unit: '', name: [], start: t.i, nameFirst: false });
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], next = toks[k + 1];
    if (t.sep) { flush(); continue; }
    let num = t.num ? (FRAC[t.num] ?? t.num.replace(/\s/g, '')) : null;
    if (num === null && t.word in WORDS) {
      if (t.word !== 'a' && t.word !== 'an') num = WORDS[t.word];
      else if (next && UNIT_WORDS.includes(next.word)) num = 1;
    }
    if (num !== null) {
      if (cur?.qty !== '' && cur?.qty !== undefined && cur.name.length) flush();
      const c = item(t);
      c.nameFirst = c.name.length > 0;
      c.qty = String(num);
      if (next && (next.word === 'a' || next.word === 'an')) k++; // "half a cup"
      continue;
    }
    const w = t.word;
    if (w === 'and' && cur?.qty && toks.slice(k + 1, k + 3).some((x) => x.word === 'half')) { // "one and a half"
      cur.qty = String(+cur.qty + 0.5);
      k += next.word === 'half' ? 1 : 2;
      continue;
    }
    // a separator word only counts once it is finished ("and " not the start of another word)
    if (SEP_WORDS.includes(w) && t.end < src.length) { flush(); continue; }
    if (w === 'x' || (w === 'of' && cur?.unit)) continue;
    if (cur?.qty && !cur.unit && UNIT_WORDS.includes(w)) { cur.unit = w; continue; }
    if (cur?.qty && cur.nameFirst) flush();
    item(t).name.push(w);
  }
  flush();
  return out.map((c) => ({ start: c.start, name: c.name.join(' '), qty: c.qty, text: [c.qty, c.unit, c.name.join(' ')].filter(Boolean).join(' ') }));
}

// Which items are finished while the user is still typing, and what stays in the box.
export function takeFinished(text) {
  const items = splitItems(text);
  if (/([,;\n+&]|\b(and|with|then|also|plus)\s)\s*$/i.test(text)) return { done: items.map((x) => x.text), rest: '' };
  if (items.length < 2) return { done: [], rest: text };
  // "paneer 75 c" may still become "75 cup", so wait for the rest of the word
  const tail = (text.match(/[a-z]+$/i)?.[0] || '').toLowerCase();
  if (tail && UNIT_WORDS.some((u) => u.startsWith(tail)) && items.at(-1).name === tail) return { done: [], rest: text };
  const last = items.at(-1);
  return { done: items.slice(0, -1).map((x) => x.text), rest: text.slice(last.start) };
}

// Turn free text into [{ n, q, p, f, k, unknown? }]
export function parseFood(text) {
  const out = [];
  for (let { text: seg } of splitItems(text)) {
    seg = seg.toLowerCase();
    let qty = 1, unit = '', name = seg;
    const m = seg.match(QTY);
    if (m) {
      const raw = m[1];
      qty = raw === '½' ? 0.5 : raw === '¼' ? 0.25 : raw === '¾' ? 0.75 : raw.includes('/') ? raw.split('/').reduce((a, b) => a / (+b.trim() || 1)) : +raw;
      unit = m[2] || '';
      name = (seg.slice(0, m.index) + ' ' + seg.slice(m.index + m[0].length)).replace(/^\s*of\s+/, '').replace(/\s+/g, ' ').trim();
    }
    if (!name) continue;
    if (!(qty > 0) || qty > 5000) qty = 1;
    const f = findFood(name);
    if (!f) { out.push({ n: name, q: r1(qty) + (unit ? ' ' + unit : ' ×'), p: 0, f: 0, k: 0, unknown: true }); continue; }
    let factor = qty;
    const key = UNIT_KEY[unit];
    if (key && (key !== f.u || key === 'g')) factor = (qty * (key !== 'g' && f.v && ['cup', 'bowl', 'katori', 'glass', 'plate'].includes(key) ? f.v : UNIT_G[unit])) / f.g;
    const shown = f.names[0].replace(/\b\w/g, (c) => c.toUpperCase());
    out.push({ n: shown, q: key ? r1(qty) + ' ' + unit.replace(/^glasses$/, 'glass').replace(/(?<!s)s$/, '') : r1(qty) + (f.u === 'pc' ? ' pc' : ' × ' + (f.u === 'g' ? f.g + 'g' : f.u)), p: r1(f.p * factor), f: r1(f.f * factor), k: Math.round(f.k * factor), c: r1(f.c * factor), t: r1(f.t * factor), s: r1(f.s * factor), na: Math.round(f.na * factor) });
  }
  return out;
}

// Entries saved before carbs and fat existed: work them out from the food and its calories.
export function fillIn(x) {
  if (x.c !== undefined) return x;
  const f = FOODS.find((y) => y.names[0] === String(x.n).toLowerCase());
  if (!f) return x;
  const m = f.k && x.k ? x.k / f.k : 1;
  return { ...x, c: r1(f.c * m), t: r1(f.t * m), s: r1(f.s * m), na: Math.round(f.na * m) };
}

// Daily limits from body details (Mifflin-St Jeor for energy; WHO limits for added sugar and salt).
export const ACTIVITY = { low: ['Mostly sitting', 1.2], light: ['Light: walks, 1–3 workouts a week', 1.375], mid: ['Active: 3–5 workouts a week', 1.55], high: ['Very active: hard daily training', 1.725] };
export const GOALS = { lose: ['Lose weight', -400], keep: ['Stay the same', 0], gain: ['Gain weight or muscle', 300] };
export function targetsFor(b, w) {
  if (!b || !w || !(b.age >= 18)) return null;
  const male = b.sex === 'm', bmi = w / (b.h / 100) ** 2;
  const burn = (10 * w + 6.25 * b.h - 5 * b.age + (male ? 5 : -161)) * (ACTIVITY[b.act] || ACTIVITY.low)[1];
  const goal = b.goal === 'lose' && bmi < 18.5 ? 'keep' : b.goal; // never push an underweight person to eat less
  const kcal = Math.round(Math.max(male ? 1500 : 1200, burn + (GOALS[goal] || GOALS.keep)[1]) / 10) * 10;
  const fat = Math.round((kcal * 0.27) / 9);
  return { kcal, t: fat, c: Math.round((kcal - fat * 9 - w * 1.2 * 4) / 4), s: Math.round((kcal * 0.1) / 4), salt: 5, bmi: Math.round(bmi * 10) / 10 };
}

// ---- auto-suggest while typing ----
const SEP = /[,;\n+&]\s*|\s+(?:and|with)\s+/gi;
function tailOf(text) {
  let cut = 0, m;
  SEP.lastIndex = 0;
  while ((m = SEP.exec(text))) cut = m.index + m[0].length;
  return { head: text.slice(0, cut), seg: text.slice(cut) };
}
// what the user is typing right now: { qty: "2 ", q: "id" }
function splitSeg(seg) {
  const lead = seg.match(/^\s*/)[0];
  const body = seg.slice(lead.length).toLowerCase();
  const m = body.match(/^((?:\d+(?:\.\d+)?(?:\s*\/\s*\d+)?|½|¼|¾|half|quarter|one|two|three|four|five|six|a|an)\s*(?:(?:g|gm|gms|gram|grams|kg|ml|cups?|katoris?|bowls?|glass(?:es)?|plates?|tbsp|tsp|scoops?|slices?|pcs?|pieces?|nos?)\b\s*(?:of\s+)?)?)(.*)$/);
  return m && m[2] !== body ? { lead, qty: seg.slice(lead.length, lead.length + m[1].length), q: m[2] } : { lead, qty: '', q: body };
}
export function suggestFood(text) {
  const { seg } = tailOf(String(text || ''));
  const q = norm(splitSeg(seg).q);
  if (!q) return ['egg', 'dal', 'paneer', 'curd', 'spinach', 'broccoli', 'carrot', 'cucumber'];
  const best = new Map();
  for (const { a, f } of ALIASES) {
    let sc = a.startsWith(q) ? 0 : a.split(' ').some((w) => w.startsWith(q)) ? 1 : q.length >= 3 && a.includes(q) ? 2 : 9;
    if (sc === 9) continue;
    sc += a.length / 100;
    if (!best.has(f) || best.get(f)[0] > sc) best.set(f, [sc, a]);
  }
  return [...best.values()].sort((x, y) => x[0] - y[0]).slice(0, 8).map((v) => v[1]);
}
export function applySuggestion(text, name) {
  const { head, seg } = tailOf(String(text || ''));
  const { lead, qty } = splitSeg(seg);
  return head + lead + qty + name + (qty ? ', ' : ' ');
}

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { rouletteReturn } from "../src/games.js";

const read = name => readFileSync(new URL("../public/" + name, import.meta.url), "utf8");
// Game scripts in the order index.html loads them.
const readGames = () => [...read("index.html").matchAll(/<script src="\/(js\/games[\w-]*\.js)/g)].map(m => read(m[1])).join("\n");
const html = read("index.html");

test("all scripts referenced by the page exist and compile together", () => {
  const scripts = [...html.matchAll(/<script src="\/([^?"]+)/g)].map(m => m[1]);
  assert.ok(scripts.includes("js/init.js"));
  new vm.Script(scripts.map(read).join("\n;\n"));
});

test("lobby lists seventeen unique games and retains the PvP duel", () => {
  const ids = vm.runInNewContext(read("js/core.js") + "\nGAMES.map(g => g.id)", {});
  assert.equal(new Set(ids).size, 17);
  assert.equal(ids.length, 17);
  assert.ok(!ids.includes("coinflip"));
  assert.match(html, /data-pvp-game="coinflip"/);
});

test("American roulette pays 36 units across all 38 pockets on even-money bets", () => {
  for (const type of ["red","black","odd","even","low","high"]) {
    let total = 0;
    for (let n = 0; n < 38; n++) total += rouletteReturn({type, amount: 1}, n);
    assert.equal(total, 36, type);
  }
});

test("a late admin response cannot replace more recent search results", async () => {
  const pending = [], rendered = [];
  const ctx = vm.createContext({ S: {data:{user:{isAdmin:true}}}, URLSearchParams,
    $: () => null, api: () => new Promise(resolve => pending.push(resolve)),
    toast: assert.fail, capture: item => rendered.push(item) });
  vm.runInContext(read("js/admin.js") + "\nrenderAdmin = capture", ctx);
  const old = ctx.loadAdmin(), recent = ctx.loadAdmin();
  pending[1]({admin:"recent"});
  await recent;
  pending[0]({admin:"old"});
  await old;
  assert.deepEqual(rendered, ["recent"]);
});

test("home shows remaining turnover, hides it in demo, and never shows a negative amount", () => {
  const elements = {};
  const ctx = vm.createContext({ S: {data:{day:{limit:5000,wagered:1250}}}, fmt:String,
    $: key => elements[key] ??= {}, cancelAnimationFrame(){}, matchMedia:()=>({matches:true}) });
  vm.runInContext(read("js/wallet.js"), ctx);
  ctx.renderBalances();
  assert.equal(elements["#remaining-bar"].value, 3750);
  assert.equal(elements["#limit-link"].hidden, false);
  ctx.S.data.day.wagered = 6000;
  ctx.renderBalances();
  assert.equal(elements["#remaining-bar"].value, 0);
  ctx.S.data.demoMode = true;
  ctx.renderBalances();
  assert.equal(elements["#limit-link"].hidden, true);
});

test("bottom navigation has visible labels and all targets exist", () => {
  const tabs = [...html.matchAll(/data-tab="(\w+)"[^\n]*?<span>([^<]+)<\/span>/g)];
  assert.equal(tabs.length, 6);
  for (const [, name] of tabs) assert.ok(html.includes('id="tab-' + name + '"'));
  assert.equal(html.split('id="limit-link"').length, 2);
});

test("welcome places the conditions before the action and starts at the top", () => {
  const title = html.indexOf('id="welcome-title"');
  const notice = html.indexOf("Нажимая", title);
  assert.ok(title > 0 && notice > title && notice < html.indexOf('id="welcome-accept"'));
  const elements = {};
  const ctx = vm.createContext({localStorage:{getItem:()=>null}, AGREEMENT_HTML:"terms",
    document:{querySelector: key => elements[key] ??= {focus(){}, querySelector: ctx.document.querySelector}}});
  vm.runInContext(read("js/core.js"),ctx);
  ctx.maybeShowWelcome();
  assert.equal(elements[".welcome-card"].scrollTop,0);
  assert.equal(elements["#app"].inert,true);
});

test("catalog initializes once, filters cards and restores the entire grid", () => {
  const grid = {dataset:{}, classList:{contains:()=>true}};
  const controls = ["all","cards","table","arcade"].map(filter => ({
    dataset:{filter}, setAttribute(k,v){this[k]=v}, addEventListener(k,f){this[k]=f}
  }));
  const items = [];
  const ctx=vm.createContext({document:{
    querySelector:key => key === "#game-grid" ? grid : null,
    querySelectorAll:key => key.includes("catalog-filters") ? controls : items
  }});
  grid.querySelectorAll=ctx.document.querySelectorAll;
  vm.runInContext(read("js/core.js")+"\n"+readGames(),ctx);
  for(const id of vm.runInContext("GAMES.map(g => g.id)",ctx)){
    items.push({dataset:{game:id},classList:{toggle(){}},addEventListener(){}});
    assert.match(read("art/"+id+".svg"), /<svg/);
  }
  ctx.renderGameGrid();
  const old = controls[0].click;
  ctx.renderGameGrid();
  assert.equal(controls[0].click,old);
  assert.equal((grid.innerHTML.match(/class="game-art"/g)||[]).length,17);
  for(const [index,count] of [[1,4],[2,4],[3,9],[0,17]]){
    controls[index].click();
    assert.equal(items.filter(card=>!card.hidden).length,count);
    assert.deepEqual(controls.filter(c=>c["aria-pressed"]==="true"),[controls[index]]);
  }
});

test("daily limit shortcut opens a visible wallet control",()=>{
  const wallet = html.split('id="tab-wallet"')[1].split('</section>')[0];
  assert.ok(wallet.includes('id="limit-card"'));
  assert.ok(read("js/init.js").includes('$("#limit-card").scrollIntoView'));
  assert.ok(!read("js/init.js").includes('#daily-card'));
});

test("history reports net change, refunds and pending rounds independently", () => {
  const box = {};
  const ctx=vm.createContext({GAMES:[],S:{data:{rounds:[50,100,150,0].map((payout,i)=>({
    bet:100,payout,status:i===3?"running":"settled"
  }))}},fmt:String,timeText:()=>"", $:key=>key==="#hist-list"?box:null});
  vm.runInContext(read("js/wallet.js"),ctx);
  ctx.renderHistory();
  for(const label of ["−50","Возврат","+50","В игре"]) assert.ok(box.innerHTML.includes(">"+label+"<"));
});

test("game banners distinguish net profit, partial loss and returned bets", () => {
  const ctx=vm.createContext({fmt:String});
  vm.runInContext(readGames(),ctx);
  for(const [payout,tone,title] of [[50,"lose","−50"],[100,"neutral","Возврат ставки"],[180,"win","+80"]]){
    const round={bet:100,payout};
    assert.equal(ctx.resultTone(round),tone);
    assert.ok(ctx.roundSummary(round).includes(title));
    assert.ok(ctx.roundSummary(round).includes("Выплата "+payout));
  }
});

test("reduced motion honors either system or Clover preference", () => {
  const ctx=vm.createContext({document:{documentElement:{dataset:{motion:"off"}}},matchMedia:()=>({matches:false})});
  vm.runInContext(readGames(),ctx);
  assert.equal(ctx.reduceMotion(),true);
  ctx.document.documentElement.dataset.motion="on";
  assert.equal(ctx.reduceMotion(),false);
  ctx.matchMedia=()=>({matches:true});
  assert.equal(ctx.reduceMotion(),true);
});

test("arena estimates both stakes and the rounded fee",()=>{
  const ctx=vm.createContext({});
  vm.runInContext(read("js/social.js"),ctx);
  assert.deepEqual({...ctx.duelEstimate(25,700)}, {bank:50,fee:3,prize:47});
});
test("arena poll ignores an old match and never overlaps",async()=>{
  let resolve, calls=0;
  const ctx=vm.createContext({document:{hidden:false},api:()=>{calls++;return new Promise(r=>resolve=r)}});
  vm.runInContext(read("js/social.js")+"\npvpUi.matchId='a'; pvpUi.revision=1;",ctx);
  const first=ctx.fetchPvpMatch();
  await ctx.fetchPvpMatch();
  assert.equal(calls,1);
  vm.runInContext("pvpUi.revision++; pvpUi.lastJson='newer'",ctx);
  resolve({status:"active"});
  await first;
  assert.equal(vm.runInContext("pvpUi.lastJson",ctx),"newer");
  assert.equal(vm.runInContext("pvpUi.polling",ctx),false);
});

test("admin jumps target existing controls and reserve share rounds down",()=>{
  const ctx=vm.createContext({});
  vm.runInContext(read("js/admin.js"),ctx);
  assert.equal(ctx.reserveShare(103,50),51);
  assert.equal(ctx.reserveShare(-100,25),0);
  for(const [,id] of html.matchAll(/data-jump="([^"]+)"/g)) assert.ok(html.includes('id="'+id+'"'),id);
});

test("Back closes a sheet before the game and leaves welcome untouched",()=>{
  const flags={"#sheet":{hidden:false},"#welcome":{hidden:true},"#app":{hidden:false},"#pvp-screen":{hidden:true},"#chess":{hidden:false},"#cicada":{hidden:true}};
  const ctx=vm.createContext({$:key=>flags[key], S:{game:"dice",tab:"games"},
    closeChess(){flags["#chess"].hidden=true},cicadaClose(){flags["#cicada"].hidden=true},
    closeSheet(){flags["#sheet"].hidden=true},closeGame(){ctx.S.game=null}});
  const init=read("js/init.js");
  vm.runInContext(init.slice(init.indexOf("function cloverBack"),init.lastIndexOf('document.addEventListener("keydown"')),ctx);
  assert.equal(ctx.cloverBack(),true);
  assert.equal(ctx.S.game,"dice");
  assert.equal(ctx.cloverBack(),true);
  assert.equal(flags["#chess"].hidden,true);
  assert.equal(ctx.cloverBack(),true);
  assert.equal(ctx.S.game,null);
  assert.equal(ctx.cloverBack(),false);
  flags["#welcome"].hidden=false;
  assert.equal(ctx.cloverBack(),false);
});

test("only confirmed payouts get a payment success message",()=>{
  const ctx=vm.createContext({fmt:String});
  vm.runInContext(read("js/wallet.js"),ctx);
  for(const status of ["processing","queued","review","cancelled","failed",undefined]){
    assert.doesNotMatch(ctx.withdrawalMessage({status,coins:95},3),/Выведено/);
  }
  assert.equal(ctx.withdrawalMessage({status:"paid",coins:95}),"Выведено 95 M");
});

test("withdrawal status filter follows state refresh and shows the matching ID", () => {
  const box = {}, select = { value:"review" };
  const withdrawals = ["queued","review","paid"].map((status,i)=>({status,id:"tx-"+i,chips:100,fee:5,coins:95}));
  const ctx=vm.createContext({S:{data:{withdrawals}},fmt:String,escapeHtml:String,timeText:()=>"",
    $:key=>key==="#wd-list"?box:select});
  vm.runInContext(read("js/wallet.js"),ctx);
  ctx.renderWithdrawals();
  assert.match(box.innerHTML,/tx-1/);
  assert.doesNotMatch(box.innerHTML,/tx-0|tx-2/);
  withdrawals[1].status="paid";
  ctx.renderWithdrawals();
  assert.match(box.innerHTML,/таким статусом нет/);
  select.value="";
  ctx.renderWithdrawals();
  assert.match(box.innerHTML,/tx-0[\s\S]*tx-1[\s\S]*tx-2/);
});

test("withdrawal preserves amount on repricing and stops if closed during validation", async () => {
  const elements = {}, S = {}, messages = [];
  const $ = id => elements[id] ||= {addEventListener(type, fn) { this[type] = fn; }};
  let bps = 125, closeDuringCheck = false;
  const ctx = vm.createContext({ $, S, fmt:String, timeText:()=> "14:00",
    toast:m=>messages.push(m), openSheet:()=>{}, apply:data=>S.data=data,
    api:async path=>{
      assert.equal(path,"/api/state");
      if (closeDuringCheck) $("#sheet").hidden=true;
      return {chips:1000,config:{minWithdraw:10,maxWithdraw:900,withdrawFeeBps:bps,withdrawFeeRefreshAt:50}};
    }});
  vm.runInContext(read("js/wallet.js"),ctx);
  await ctx.withdrawSheet();
  assert.match($("#withdraw-rate").textContent,/1,25%.*14:00/);
  const input = $("#withdraw-amount"), button = $("#withdraw-go");
  input.value="800";
  input.input();
  assert.equal($("#withdraw-net").textContent,"790 M");
  bps=300;
  await button.click();
  assert.equal(input.value,"800");
  assert.equal($("#withdraw-net").textContent,"776 M");
  assert.equal(button.disabled,false);
  assert.match(messages[0],/подтверди/);
  closeDuringCheck=true;
  await button.click();
  assert.equal(messages.length,1);
});

test("Dice shows strict odds but retains server pricing at every threshold", async () => {
  const {diceMultiplier,diceWin}=await import("../src/games.js");
  const ctx=vm.createContext({fmt:String});
  vm.runInContext(readGames(),ctx);
  for(const direction of ["over","under"]) for(let target=2;target<=98;target++) {
    const quote=ctx.dicePreview(direction,target,1234);
    let wins=0;
    for(let i=0;i<10000;i++) wins+=Number(diceWin(direction,target,i/100));
    assert.equal(quote.wins,wins);
    assert.equal(quote.payout,Math.floor(1234*diceMultiplier(direction,target)));
  }
  for(const [roll,relation] of [[49,"<"],[50,"="]]) {
    const html=ctx.diceBanner({bet:50,payout:0,result:{roll,target:50,direction:"over",win:false}});
    assert.ok(html.includes(roll+".00 "+relation+" 50"));
    assert.match(html,/−50/);
  }
});

test("Hi-Lo restores the committed bet, displays capped returns and disables impossible picks", async () => {
  const {sanitizeRound}=await import("../src/core.js");
  const {BJ_RANKS,hiloMultiplier}=await import("../src/games.js");
  const body={}, S={hilo:{bet:2},data:{config:{}}};
  const ctx=vm.createContext({S,fmt:String,escapeHtml:String,$:id=>id==="#game-body"?body:null,$$:()=>[]});
  vm.runInContext(readGames(),ctx);
  for(const [baseRank,rank] of BJ_RANKS.entries()){
    const round=sanitizeRound({game:"hilo",bet:100,status:"running",max_payout:80,
      state_json:JSON.stringify({baseRank,baseCard:{rank,suit:"♠"},secondRank:5,
        multHigher:hiloMultiplier(baseRank,"higher"),multLower:hiloMultiplier(baseRank,"lower")})});
    assert.equal(round.state.higherCount+round.state.lowerCount,48);
    assert.equal(round.state.secondRank,undefined);
    S.data.rounds=[round];
    ctx.renderHilo();
    assert.match(body.innerHTML,/100 фишек/);
    assert.doesNotMatch(body.innerHTML,/hilo-bet/);
    assert.match(body.innerHTML,/Выплата 80/);
    assert.equal(body.innerHTML.includes('data-dir="lower" disabled'),baseRank===0);
    assert.equal(body.innerHTML.includes('data-dir="higher" disabled'),baseRank===12);
  }
});

test("Mines keeps picked cells disabled, respects payout cap and retains the final board", () => {
  const area={}, banner={}, actions={}, round={status:"running",bet:100,state:{picks:[0,4],mines:5,multiplier:2,maxPayout:130}};
  const ctx=vm.createContext({S:{mines:{round,mines:3}},fmt:String,GEM_SVG:"gem",BOMB_SVG:"bomb",
    $:id=>id==="#mines-area"?area:id==="#mines-banner"?banner:id==="#mines-actions"?actions:null,$$:()=>[]});
  vm.runInContext(readGames(),ctx);
  ctx.renderMinesArea();
  assert.match(area.innerHTML,/Клетка 1, открыта" disabled/);
  assert.match(actions.innerHTML,/Забрать 130/);
  round.status="settled";
  round.result={picks:[0,4],mines:5,hit:2,deck:[0,0,1],win:false};
  delete round.state;
  ctx.renderMinesArea();
  assert.match(area.innerHTML,/2 \/ 20/);
  assert.match(area.innerHTML,/Клетка 3, подрыв/);
  assert.equal(area.innerHTML.match(/mine-cell safe/g).length,2);
  assert.match(banner.innerHTML,/−100/);
  assert.equal(actions.innerHTML,"");
});

test("Blackjack restores the hand and offers double only on two cards with enough chips", () => {
  const body={}, card={rank:"5",suit:"♠"};
  const hand={game:"blackjack",demo:false,bet:100,status:"running",state:{
    player:[card,card],playerValue:10,dealerUp:card,dealerCount:2,maxPayout:300}};
  const S={bj:{},data:{activeRounds:[hand],rounds:[],config:{maxWin:800},chips:80}};
  const ctx=vm.createContext({S,fmt:String,escapeHtml:String,$:id=>id==="#game-body"?body:null});
  vm.runInContext(readGames(),ctx);
  ctx.renderBlackjack();
  assert.match(body.innerHTML,/id="bj-double"\s+disabled/);
  assert.match(body.innerHTML,/300 фишек/);
  assert.doesNotMatch(body.innerHTML,/bj-start|bj-bet/);
  S.data.chips=100;
  ctx.renderBlackjack();
  assert.match(body.innerHTML,/id="bj-double"\s+>Удвоить до 200/);
  hand.state.player.push(card);
  ctx.renderBlackjack();
  assert.doesNotMatch(body.innerHTML,/bj-double/);
  S.data.demoMode=true;
  assert.equal(ctx.restoreHand("blackjack",hand),null);
});

test("polling slows down when nothing happens",()=>{
  const ctx=vm.createContext({document:{addEventListener(){}}});
  const src=read("js/chat.js");
  vm.runInContext(src.slice(0,src.indexOf("async function loadChat"))+"\nchat.activeAt=1e6; chat.touchedAt=1e6;",ctx);
  assert.deepEqual([1e6+1000,1e6+90000,1e6+200000,1e6+400000].map(t=>ctx.chatDelay(t)),[4000,8000,15000,60000]);
  const arena=vm.createContext({});
  vm.runInContext(read("js/social.js")+"\npvpUi.changedAt=1e6;",arena);
  assert.deepEqual([1e6+1000,1e6+30000,1e6+120000].map(t=>arena.pvpDelay(t)),[1500,3000,5000]);
});

test("board moves: castling, en passant, promotion and piece matching",()=>{
  const ctx=vm.createContext({});
  vm.runInContext(read("js/board.js"),ctx);
  const plain=o=>JSON.parse(JSON.stringify(o));
  assert.deepEqual(plain(ctx.applyUci({e1:"K",h1:"R"},"e1g1")),{g1:"K",f1:"R"});
  assert.deepEqual(plain(ctx.applyUci({e5:"P",d5:"p"},"e5d6")),{d6:"P"});
  assert.deepEqual(plain(ctx.applyUci({a7:"P",b8:"n"},"a7b8q")),{b8:"Q"});
  // a capture keeps the mover and drops the taken piece
  const r=ctx.matchPieces([{sq:"d1",type:"Q"},{sq:"d8",type:"q"}],{d8:"Q"},"d1d8");
  assert.equal(r.keep[0][0].sq,"d1"); assert.equal(r.keep[0][1].sq,"d8"); assert.equal(r.gone[0].type,"q"); assert.equal(r.born.length,0);
});

test("every one-shot game has colours, or its play button is invisible", () => {
  const ids = vm.runInNewContext(read("js/games-modern.js").match(/const MODERN_GAMES = \[[^\]]*\]/)[0] + ";MODERN_GAMES", {});
  for (const id of ids) assert.match(read("clover.css"), new RegExp(`\\[data-game=${id}\\]\\{--a:`), id);
});

test("a win is celebrated once, when its banner appears", () => {
  let banners = [];
  const ctx = vm.createContext({queueMicrotask(){}, clearTimeout(){}, setTimeout(){},
    document:{addEventListener(){}, querySelector:()=>null, querySelectorAll:()=>banners},
    MutationObserver:class{observe(){}}});
  vm.runInContext(read("js/juice.js")+"\nvar flown=[]; flyChips=(from,count)=>flown.push(count); cloverSay=()=>{};",ctx);
  const banner = () => ({dataset:{}});
  banners=[banner()]; ctx.juiceReveal();
  ctx.juiceRound({bet:20,payout:40}); ctx.juiceReveal();
  assert.equal(ctx.flown.length,0,"a banner already on screen is not a new result");
  banners=[banner()]; ctx.juiceReveal(); ctx.juiceReveal();
  assert.deepEqual([...ctx.flown],[10]);
  ctx.juiceRound({bet:20,payout:100}); banners=[banner()]; ctx.juiceReveal();
  ctx.juiceRound({bet:20,payout:0}); banners=[banner()]; ctx.juiceReveal();
  assert.deepEqual([...ctx.flown],[10,24]);
});

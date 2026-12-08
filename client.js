(() => {
const $=id=>document.getElementById(id);
const socket=io();
let mode="5v5",room=null,isHost=false,lastState=null,move={x:0,y:0},myId=null,matchStarted=false;
const screens=["home","lobby","match"];
function show(id){screens.forEach(s=>$(s).classList.toggle("hidden",s!==id))}
document.querySelectorAll(".mode").forEach(b=>b.onclick=()=>{document.querySelectorAll(".mode").forEach(x=>x.classList.remove("selected"));b.classList.add("selected");mode=b.dataset.mode});
function error(msg){alert(msg)}
function enterLobby(data){room=data.room;isHost=data.host;show("lobby");$("code").textContent=room.code;$("start").classList.toggle("hidden",!isHost);renderRoom(room)}
function renderRoom(r){$("roomInfo").textContent=`${r.mode} • ${r.players.length}/${r.maxPlayers} لاعب • ${r.state==="waiting"?"في انتظار البداية":"المباراة جارية"}`;$("roster").innerHTML=[0,1].map(team=>`<div><b>${escapeHtml(r.teams[team])}</b><br>${r.players.filter(p=>p.team===team).map(p=>escapeHtml(p.name)).join("، ")||"بانتظار اللاعبين"}</div>`).join("")}
function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
$("create").onclick=()=>socket.emit("createRoom",{name:$("playerName").value.trim()||"لاعب",mode,teamA:$("teamA").value,teamB:$("teamB").value},res=>res.ok?enterLobby(res):error(res.error));
$("join").onclick=()=>socket.emit("joinRoom",{name:$("playerName").value.trim()||"لاعب",code:$("roomCode").value.trim().toUpperCase()},res=>res.ok?enterLobby(res):error(res.error));
$("copy").onclick=()=>navigator.clipboard?.writeText(room.code).then(()=>$("copy").textContent="تم النسخ");
$("start").onclick=()=>socket.emit("startMatch",{},res=>{if(!res.ok)error(res.error)});
$("leave").onclick=()=>{socket.disconnect();location.reload()};
socket.on("connect",()=>myId=socket.id);
socket.on("roomUpdate",r=>{room=r;if(!$("lobby").classList.contains("hidden"))renderRoom(r)});
socket.on("matchStarted",s=>{matchStarted=true;show("match");render(s)});
socket.on("state",s=>{lastState=s;if(matchStarted)render(s)});
socket.on("disconnect",()=>{if(matchStarted)$("matchStatus").textContent="انقطع الاتصال بالخادم"});
const canvas=$("field"),ctx=canvas.getContext("2d");
function render(s){$("scoreA").textContent=s.score[0];$("scoreB").textContent=s.score[1];$("labelA").textContent=s.teams[0];$("labelB").textContent=s.teams[1];let t=Math.ceil(s.timeLeft);$("clock").textContent=`0${Math.floor(t/60)}:${String(t%60).padStart(2,"0")}`;draw(s);if(s.state==="finished")$("matchStatus").textContent="انتهت المباراة!"}
function draw(s){ctx.clearRect(0,0,900,560);for(let i=0;i<10;i++){ctx.fillStyle=i%2?"#168347":"#13783e";ctx.fillRect(i*90,0,90,560)}ctx.strokeStyle="#eaffef";ctx.lineWidth=3;ctx.strokeRect(8,8,884,544);ctx.beginPath();ctx.moveTo(450,8);ctx.lineTo(450,552);ctx.stroke();ctx.beginPath();ctx.arc(450,280,72,0,Math.PI*2);ctx.stroke();ctx.strokeRect(8,175,115,210);ctx.strokeRect(777,175,115,210);ctx.strokeRect(8,225,48,110);ctx.strokeRect(844,225,48,110);
for(const p of s.players){ctx.beginPath();ctx.fillStyle=p.team===0?"#f4f7ff":"#e94747";ctx.arc(p.x,p.y, s.mode==="11v11"?10:14,0,Math.PI*2);ctx.fill();ctx.lineWidth=2;ctx.strokeStyle="#fff";ctx.stroke();if(p.id===myId){ctx.fillStyle="#ffed61";ctx.font="bold 15px Arial";ctx.textAlign="center";ctx.fillText("▼",p.x,p.y-18)}}
ctx.beginPath();ctx.fillStyle="#fff";ctx.arc(s.ball.x,s.ball.y,9,0,Math.PI*2);ctx.fill();ctx.strokeStyle="#222";ctx.stroke()}
function sendInput(){if(socket.connected&&matchStarted)socket.emit("input",move)}
setInterval(sendInput,35);
function kick(power){if(!lastState)return;const p=lastState.players.find(x=>x.id===myId);if(!p)return;const angle=Math.hypot(move.x,move.y)>.15?Math.atan2(move.y,move.x):(p.team===0?0:Math.PI);socket.emit("kick",{angle,power})}
$("pass").onclick=()=>kick(4.5);$("shoot").onclick=()=>kick(9);
$("exitMatch").onclick=()=>{socket.disconnect();location.reload()};
const joy=$("joystick"),nub=$("nub");let active=false,cx=0,cy=0;
joy.addEventListener("pointerdown",e=>{active=true;joy.setPointerCapture(e.pointerId);const r=joy.getBoundingClientRect();cx=r.left+r.width/2;cy=r.top+r.height/2;joyMove(e)});
joy.addEventListener("pointermove",e=>{if(!active)return;joyMove(e)});
function joyMove(e){const r=joy.getBoundingClientRect(),max=r.width*.35;let dx=e.clientX-cx,dy=e.clientY-cy,d=Math.hypot(dx,dy);if(d>max){dx=dx/d*max;dy=dy/d*max}nub.style.transform=`translate(${dx}px,${dy}px)`;move={x:dx/max,y:dy/max}}
function joyEnd(){active=false;move={x:0,y:0};nub.style.transform=""}
joy.addEventListener("pointerup",joyEnd);joy.addEventListener("pointercancel",joyEnd);
window.addEventListener("keydown",e=>{if(e.key==="ArrowLeft"||e.key==="a")move.x=-1;if(e.key==="ArrowRight"||e.key==="d")move.x=1;if(e.key==="ArrowUp"||e.key==="w")move.y=-1;if(e.key==="ArrowDown"||e.key==="s")move.y=1;if(e.key===" ")kick(9)});
window.addEventListener("keyup",e=>{if(["ArrowLeft","ArrowRight","a","d"].includes(e.key))move.x=0;if(["ArrowUp","ArrowDown","w","s"].includes(e.key))move.y=0});
})();
const API_BASE_URL = "https://ebuspaybackend-1.onrender.com/api";
const PAYSTACK_PUBLIC_KEY = "pk_live_6285198feb88d1bf9515732e6eea990012a8344e";

let authToken = localStorage.getItem("ebuspay_token");
let currentUser = JSON.parse(localStorage.getItem("ebuspay_user")) || null;

// ================== INIT ==================
document.addEventListener("DOMContentLoaded", () => {
    updateNavbar();
    if(authToken && currentUser){
        showDashboard();
        loadUserData();
    } else showAuth();
    setupEventListeners();
    loadNews(); // Public news
    if(currentUser?.isAdmin) loadAdminDashboardNews(); // Admin-only news edit
});

// ================== NAVBAR ==================
function updateNavbar(){
    const authSection = document.getElementById("auth-section");
    if(authToken && currentUser){
        authSection.innerHTML = `
            <div class="user-info">
                <img src="${currentUser.avatar || 'https://via.placeholder.com/35'}" alt="Avatar">
                <span>Hi, ${currentUser.name}</span>
                <button id="logoutBtn" class="btn-secondary">Sign Out</button>
            </div>
        `;
        document.getElementById("logoutBtn").addEventListener("click", handleLogout);
    } else {
        authSection.innerHTML = `<a href="#" id="showLogin">Login</a>`;
        document.getElementById("showLogin")?.addEventListener("click", e=>{ e.preventDefault(); showAuth(); });
    }
}

// ================== VIEWS ==================
function showAuth(){ document.getElementById("authContainer").style.display="flex"; document.getElementById("dashboard").style.display="none"; }
function showDashboard(){ document.getElementById("authContainer").style.display="none"; document.getElementById("dashboard").style.display="block"; }
function showSignup(){ document.getElementById("loginCard").style.display="none"; document.getElementById("signupCard").style.display="block"; }
function showLogin(){ document.getElementById("signupCard").style.display="none"; document.getElementById("loginCard").style.display="block"; }

// ================== EVENT LISTENERS ==================
function setupEventListeners(){
    document.getElementById("showSignup")?.addEventListener("click", e=>{ e.preventDefault(); showSignup(); });
    document.getElementById("showLogin")?.addEventListener("click", e=>{ e.preventDefault(); showLogin(); });
    document.getElementById("signupForm")?.addEventListener("submit", handleSignup);
    document.getElementById("loginForm")?.addEventListener("submit", handleLogin);
    document.getElementById("depositBtn")?.addEventListener("click", ()=>document.getElementById("depositModal").classList.add("active"));
    document.getElementById("closeModal")?.addEventListener("click", ()=>document.getElementById("depositModal").classList.remove("active"));
    document.getElementById("depositForm")?.addEventListener("submit", handleDeposit);
}

// ================== AUTH ==================
async function handleSignup(e){
    e.preventDefault();
    const name = document.getElementById("signupName").value;
    const email = document.getElementById("signupEmail").value;
    const password = document.getElementById("signupPassword").value;
    try{
        const res = await fetch(`${API_BASE_URL}/auth/signup`,{
            method:"POST",
            headers:{"Content-Type":"application/json"},
            body:JSON.stringify({name,email,password})
        });
        const data = await res.json();
        if(res.ok){ alert("Account created! Login now."); showLogin(); document.getElementById("signupForm").reset(); }
        else alert(data.message||"Signup failed");
    }catch(err){ console.error(err); alert("Error creating account"); }
}

async function handleLogin(e){
    e.preventDefault();
    const email = document.getElementById("loginEmail").value;
    const password = document.getElementById("loginPassword").value;
    try{
        const res = await fetch(`${API_BASE_URL}/auth/login`,{
            method:"POST",
            headers:{"Content-Type":"application/json"},
            body:JSON.stringify({email,password})
        });
        const data = await res.json();
        if(res.ok){
            authToken = data.token;
            currentUser = data.user;
            localStorage.setItem("ebuspay_token",authToken);
            localStorage.setItem("ebuspay_user",JSON.stringify(currentUser));
            updateNavbar(); showDashboard(); loadUserData();
            if(currentUser.isAdmin) loadAdminDashboardNews();
        } else alert(data.message||"Login failed");
    }catch(err){ console.error(err); alert("Login error"); }
}

function handleLogout(){
    localStorage.removeItem("ebuspay_token");
    localStorage.removeItem("ebuspay_user");
    authToken=null; currentUser=null;
    updateNavbar(); showAuth();
}

// ================== USER DATA ==================
async function loadUserData(){
    if(!authToken) return;
    try{
        const res = await fetch(`${API_BASE_URL}/user/profile`,{ headers:{Authorization:`Bearer ${authToken}`}});
        if(res.ok){
            const data = await res.json();
            currentUser = data.user;
            document.getElementById("userName").textContent = currentUser.name;
            document.getElementById("userEmail").textContent = currentUser.email;
            document.getElementById("balanceAmount").textContent = currentUser.balance.toFixed(2);
            await loadTransactions();
        }
    }catch(err){ console.error(err); }
}

// ================== TRANSACTIONS ==================
async function loadTransactions(){
    try{
        const res = await fetch(`${API_BASE_URL}/transactions`,{ headers:{Authorization:`Bearer ${authToken}`}});
        if(res.ok){
            const data = await res.json();
            displayTransactions(data.transactions || []);
        }
    }catch(err){ console.error(err); }
}

function displayTransactions(transactions){
    const container = document.getElementById("transactionsList");
    if(!container) return;
    if(transactions.length===0){ container.innerHTML='<p class="no-transactions">No transactions yet</p>'; return; }
    container.innerHTML = transactions.map(tx=>`
        <div class="transaction-item">
            <div>
                <h4>${tx.type}</h4>
                <p>${new Date(tx.date).toLocaleString()}</p>
            </div>
            <div>₦${tx.amount.toFixed(2)}</div>
        </div>
    `).join('');
}

// ================== PAYSTACK DEPOSIT ==================
function handleDeposit(e){
    e.preventDefault();
    const amount = parseFloat(document.getElementById("depositAmount").value);
    if(amount < 100){ return alert("Minimum deposit ₦100"); }

    const handler = PaystackPop.setup({
        key: PAYSTACK_PUBLIC_KEY,
        email: currentUser.email,
        amount: amount*100,
        currency: 'NGN',
        ref: 'EBUS_' + Math.floor(Math.random() * 1000000000),
        callback: function(response){ verifyPayment(response.reference, amount); },
        onClose: function(){ alert('Transaction cancelled'); }
    });
    handler.openIframe();
    document.getElementById("depositModal").classList.remove("active");
}

async function verifyPayment(reference, amount){
    try{
        const res = await fetch(`${API_BASE_URL}/payments/verify`,{
            method:"POST",
            headers:{Authorization:`Bearer ${authToken}`, "Content-Type":"application/json"},
            body: JSON.stringify({reference, amount})
        });
        const data = await res.json();
        if(res.ok && data.success){ await processDeposit(amount, reference); }
        else alert("Payment verification failed.");
    }catch(err){ console.error(err); alert("Error verifying payment"); }
}

async function processDeposit(amount, reference){
    try{
        const res = await fetch(`${API_BASE_URL}/transactions/deposit`,{
            method:"POST",
            headers:{Authorization:`Bearer ${authToken}`, "Content-Type":"application/json"},
            body: JSON.stringify({amount, reference})
        });
        const data = await res.json();
        if(res.ok){ await loadUserData(); alert(`Deposit successful! ₦${amount.toFixed(2)} added.`); }
        else alert(data.message || "Deposit failed.");
    }catch(err){ console.error(err); alert("Error processing deposit"); }
}

// ================== NEWS ==================
async function loadNews(){
    const container = document.getElementById("newsList");
    container.innerHTML = "Loading latest news...";
    try{
        const res = await fetch(`${API_BASE_URL}/news`);
        const data = await res.json();
        if(data.success && data.news.length>0){
            container.innerHTML = data.news.map(n=>{
                const img = n.imageUrl ? `${API_BASE_URL.replace("/api","")}${n.imageUrl}` : "https://via.placeholder.com/300x180?text=No+Image";
                return `
                    <div class="news-card">
                        <img src="${img}" class="news-img">
                        <h3>${n.title}</h3>
                        <div class="news-content" id="content-${n.id}">${n.content}</div>
                        <span class="read-more" data-id="${n.id}">Read More</span>
                        <small>${new Date(n.createdAt).toLocaleDateString()}</small>
                    </div>
                `;
            }).join('');
            document.querySelectorAll(".read-more").forEach(btn=>{
                btn.addEventListener("click", ()=>{
                    const id = btn.getAttribute("data-id");
                    const content = document.getElementById(`content-${id}`);
                    content.classList.toggle("expanded");
                    btn.textContent = content.classList.contains("expanded") ? "Show Less" : "Read More";
                });
            });
        } else container.innerHTML = "<p style='text-align:center;'>No news yet.</p>";
    }catch(err){ container.innerHTML="<p style='color:red;'>Error loading news.</p>"; console.error(err);}
}

// ================== ADMIN NEWS EDIT ==================
async function loadAdminDashboardNews(){
    if(!currentUser?.isAdmin) return;
    document.getElementById("admin-news-section").style.display="block";
    const container = document.getElementById("adminNewsList");
    try{
        const res = await fetch(`${API_BASE_URL}/news`,{ headers:{Authorization:`Bearer ${authToken}`}});
        const data = await res.json();
        if(data.success && data.news.length>0){
            container.innerHTML = data.news.map(n=>{
                const img = n.imageUrl ? `${API_BASE_URL.replace("/api","")}${n.imageUrl}` : "https://via.placeholder.com/300x180?text=No+Image";
                return `
                    <div class="news-card">
                        <img src="${img}" class="news-img" id="admin-img-${n.id}">
                        <h3>${n.title}</h3>
                        <div class="news-content">${n.content}</div>
                        <label class="btn-primary" style="cursor:pointer; margin-top:10px;">
                            Edit Image
                            <input type="file" accept="image/*" style="display:none;" onchange="uploadNewsImage(${n.id}, this)">
                        </label>
                    </div>
                `;
            }).join('');
        } else container.innerHTML = "<p>No news yet.</p>";
    }catch(err){ console.error(err); container.innerHTML="<p>Error loading admin news.</p>";}
}

async function uploadNewsImage(newsId, input){
    const file = input.files[0];
    if(!file) return;
    const formData = new FormData();
    formData.append('image', file);
    try{
        const res = await fetch(`${API_BASE_URL}/news/${newsId}/image`,{
            method:'PUT',
            headers:{Authorization:`Bearer ${authToken}`},
            body: formData
        });
        const data = await res.json();
        if(res.ok){
            document.getElementById(`admin-img-${newsId}`).src = `${API_BASE_URL.replace("/api","")}${data.imageUrl}`;
            alert('Image updated successfully!');
        } else alert(data.message || 'Failed to update image.');
    }catch(err){ console.error(err); alert('Error uploading image.'); }
}

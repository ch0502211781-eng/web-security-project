const authModal = document.getElementById("auth-modal");
const authForm = document.getElementById("auth-form");
const authMessage = document.getElementById("auth-message");
const nameField = document.getElementById("name-field");
let authMode = "login";
let currentUser = null;

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "משהו השתבש. נסי שוב.");
  return data;
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  setTimeout(() => toast.classList.remove("show"), 2800);
}

function openAuth(mode = "login") {
  setAuthMode(mode);
  authModal.classList.remove("hidden");
}

function closeAuth() {
  authModal.classList.add("hidden");
  authMessage.textContent = "";
  authForm.reset();
}

function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === "register";
  nameField.classList.toggle("hidden", !registering);
  document.getElementById("login-tab").classList.toggle("active", !registering);
  document.getElementById("register-tab").classList.toggle("active", registering);
  document.getElementById("modal-title").textContent = registering ? "נעים להכיר!" : "טוב שחזרת.";
  document.getElementById("modal-subtitle").textContent = registering
    ? "פותחות לך מקום משלך במועדון."
    : "התחברי כדי להמשיך לגלות המלצות.";
  document.getElementById("auth-submit").innerHTML = registering
    ? "יצירת חשבון <span>↗</span>"
    : "התחברות למועדון <span>↗</span>";
  authMessage.textContent = "";
}

function updateAccountView() {
  const loggedIn = Boolean(currentUser);
  document.getElementById("auth-open").classList.toggle("hidden", loggedIn);
  document.getElementById("logout-button").classList.toggle("hidden", !loggedIn);
  document.getElementById("header-user").classList.toggle("hidden", !loggedIn);
  document.getElementById("header-user").textContent = loggedIn ? `היי, ${currentUser.name}` : "";
  document.getElementById("account-locked").classList.toggle("hidden", loggedIn);
  document.getElementById("account-content").classList.toggle("hidden", !loggedIn);

  if (loggedIn) {
    document.getElementById("profile-name").textContent = currentUser.name;
    document.getElementById("profile-email").textContent = currentUser.email;
    document.getElementById("profile-points").textContent = currentUser.points;
    document.getElementById("profile-avatar").textContent = currentUser.name.trim().charAt(0) || "M";
  }
}

function renderPosts(posts) {
  const container = document.getElementById("posts-list");
  container.replaceChildren();

  posts.forEach(post => {
    const card = document.createElement("article");
    card.className = "post-card";

    const top = document.createElement("div");
    top.className = "post-top";
    const type = document.createElement("span");
    type.className = "post-type";
    type.textContent = post.category;
    const stars = document.createElement("span");
    stars.className = "post-stars";
    stars.textContent = "★".repeat(post.rating) + "☆".repeat(5 - post.rating);
    top.append(type, stars);

    const title = document.createElement("h3");
    title.textContent = post.title;
    const review = document.createElement("p");
    review.textContent = post.text;

    const authorRow = document.createElement("div");
    authorRow.className = "post-author";
    const avatar = document.createElement("span");
    avatar.className = "author-avatar";
    avatar.textContent = (post.author || "?").charAt(0);
    const author = document.createElement("span");
    author.textContent = post.author;
    const date = document.createElement("span");
    date.className = "post-date";
    date.textContent = new Date(post.createdAt).toLocaleDateString("he-IL");
    authorRow.append(avatar, author, date);

    card.append(top, title, review, authorRow);
    container.append(card);
  });
}

async function loadPosts() {
  const data = await api("/api/posts");
  renderPosts(data.posts);
}

async function refreshUser() {
  const data = await api("/api/me");
  currentUser = data.user;
  updateAccountView();
}

document.getElementById("auth-open").addEventListener("click", () => openAuth("login"));
document.getElementById("hero-register").addEventListener("click", () => openAuth("register"));
document.getElementById("banner-register").addEventListener("click", () => openAuth("register"));
document.getElementById("account-login").addEventListener("click", () => openAuth("login"));
document.getElementById("modal-close").addEventListener("click", closeAuth);
authModal.addEventListener("click", event => {
  if (event.target.dataset.close) closeAuth();
});
document.getElementById("login-tab").addEventListener("click", () => setAuthMode("login"));
document.getElementById("register-tab").addEventListener("click", () => setAuthMode("register"));

authForm.addEventListener("submit", async event => {
  event.preventDefault();
  const body = {
    name: document.getElementById("auth-name").value,
    email: document.getElementById("auth-email").value,
    password: document.getElementById("auth-password").value
  };
  try {
    const data = await api(authMode === "register" ? "/api/register" : "/api/login", {
      method: "POST",
      body: JSON.stringify(body)
    });
    currentUser = data.user;
    updateAccountView();
    closeAuth();
    showToast(data.message);
  } catch (error) {
    authMessage.textContent = error.message;
  }
});

document.getElementById("logout-button").addEventListener("click", async () => {
  try {
    await api("/api/logout", { method: "POST" });
    currentUser = null;
    updateAccountView();
    showToast("התנתקת בהצלחה.");
  } catch (error) {
    showToast(error.message);
  }
});

document.getElementById("post-form").addEventListener("submit", async event => {
  event.preventDefault();
  const message = document.getElementById("post-message");
  try {
    const data = await api("/api/posts", {
      method: "POST",
      body: JSON.stringify({
        title: document.getElementById("post-title").value,
        category: document.getElementById("post-category").value,
        rating: document.getElementById("post-rating").value,
        text: document.getElementById("post-text").value
      })
    });
    event.target.reset();
    message.textContent = data.message;
    await loadPosts();
    showToast("ההמלצה שלך באוויר!");
  } catch (error) {
    message.textContent = error.message;
    if (error.message.includes("להתחבר")) openAuth("login");
  }
});

document.getElementById("email-form").addEventListener("submit", async event => {
  event.preventDefault();
  const message = document.getElementById("email-message");
  try {
    const data = await api("/api/account/email", {
      method: "PATCH",
      body: JSON.stringify({ email: document.getElementById("new-email").value })
    });
    currentUser = data.user;
    updateAccountView();
    event.target.reset();
    message.textContent = data.message;
  } catch (error) {
    message.textContent = error.message;
  }
});

document.getElementById("transfer-form").addEventListener("submit", async event => {
  event.preventDefault();
  const message = document.getElementById("transfer-message");
  try {
    const data = await api("/api/points/transfer", {
      method: "POST",
      body: JSON.stringify({
        recipientEmail: document.getElementById("recipient-email").value,
        amount: document.getElementById("transfer-amount").value
      })
    });
    currentUser = data.user;
    updateAccountView();
    event.target.reset();
    message.textContent = data.message;
  } catch (error) {
    message.textContent = error.message;
  }
});

async function startApp() {
  try {
    await refreshUser();
    await loadPosts();
  } catch (error) {
    showToast(error.message);
  }
}

startApp();
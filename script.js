const sampleMessages = {
    bank: "THÔNG BÁO: Tài khoản ngân hàng của quý khách đang bị khóa do nghi ngờ giao dịch bất thường. Vui lòng đăng nhập ngay tại https://secure-vcb-xacminh.com và nhập OTP để xác minh trong 15 phút.",
    police: "Tôi là cán bộ công an. Số căn cước của anh/chị liên quan đến đường dây rửa tiền. Để chứng minh vô tội, chuyển ngay 35 triệu đồng vào tài khoản tạm giữ và không được báo cho người thân.",
    prize: "Chúc mừng thuê bao của bạn đã trúng thưởng iPhone 15 Pro Max. Bấm vào bit.ly/nhan-qua-ngay và đóng phí hồ sơ 299.000đ để nhận quà trong hôm nay."
};

const HISTORY_KEY = "scamcheck_history";
const MAX_HISTORY = 10;
const MAX_LENGTH = 5000;
const THEME_STORAGE = "scamcheck_theme";

const DEFAULT_RESULT = {
    risk: "Nghi ngờ",
    signs: [],
    actions: [
        "Không bấm vào liên kết lạ.",
        "Không cung cấp OTP, mật khẩu hoặc thông tin cá nhân.",
        "Liên hệ kênh chính thức để kiểm tra lại."
    ],
    usedFallback: true
};

const input = document.getElementById("messageInput");
const charCount = document.getElementById("charCount");
const checkBtn = document.getElementById("checkBtn");
const clearBtn = document.getElementById("clearBtn");
const themeToggle = document.getElementById("themeToggle");
const clearHistoryBtn = document.getElementById("clearHistoryBtn");
const loadingArea = document.getElementById("loadingArea");
const resultArea = document.getElementById("resultArea");
const riskBadge = document.getElementById("riskBadge");
const highlightedMessage = document.getElementById("highlightedMessage");
const signList = document.getElementById("signList");
const actionList = document.getElementById("actionList");
const rawResponse = document.getElementById("rawResponse");
const friendlyMessage = document.getElementById("friendlyMessage");
const historyList = document.getElementById("historyList");

async function analyzeMessage(message)
{
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 30000);

    try
    {
        const response = await fetch("/api/analyze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({ message })
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok)
        {
            // Một số lỗi server trả kèm "message" thân thiện sẵn (ví dụ lý do bị
            // từ chối: SAFETY/RECITATION) - giữ nguyên message này thay vì chỉ
            // ném error code, để showMessage() bên dưới đọc được nội dung gốc.
            const err = new Error(data.error || `network ${response.status}`);
            if (data.message) err.friendlyMessage = data.message;
            throw err;
        }

        const rawText = data.rawText || data.text || "";
        if (!rawText)
        {
            throw new Error("empty_response");
        }

        return rawText;
    } catch (error)
    {
        if (error?.name === "AbortError")
        {
            throw new Error("timeout");
        }
        throw error;
    } finally
    {
        clearTimeout(timeoutId);
    }
}

function parseDetectiveResult(rawText)
{
    try
    {
        const text = typeof rawText === "string" ? stripCodeFence(rawText) : rawText;
        const data = typeof text === "string" ? JSON.parse(text) : text;
        return normalizeStructuredResult(data);
    } catch
    {
        const lineResult = parseLineResult(rawText);
        return lineResult || { ...DEFAULT_RESULT };
    }
}

function normalizeStructuredResult(data)
{
    const risk = normalizeRisk(data?.risk);
    const signs = Array.isArray(data?.signs)
        ? data.signs
            .map((sign) => ({
                quote: String(sign?.quote || "").trim(),
                reason: String(sign?.reason || "").trim()
            }))
            .filter((sign) => sign.quote || sign.reason)
        : [];

    const actions = Array.isArray(data?.actions)
        ? data.actions.map((action) => String(action || "").trim()).filter(Boolean).slice(0, 3)
        : [];

    return {
        risk,
        signs,
        actions: fillActions(actions),
        usedFallback: false
    };
}

function parseLineResult(rawText)
{
    try
    {
        const text = typeof rawText === "string" ? stripCodeFence(rawText) : String(rawText || "");
        const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        if (lines.length === 0) return null;

        const risk = normalizeRisk(lines[0]);
        const reason = lines[1] || "";
        const actions = (lines[2] || "")
            .split(/\s*[,;]\s*/)
            .map((item) => item.trim())
            .filter(Boolean);

        return {
            risk,
            signs: reason ? [{ quote: "", reason }] : [],
            actions: fillActions(actions),
            usedFallback: false
        };
    } catch
    {
        return null;
    }
}

function stripCodeFence(text)
{
    return String(text || "").replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
}

function normalizeRisk(risk)
{
    const value = String(risk || "").toLowerCase();
    if (value.includes("an")) return "An toàn";
    if (value.includes("nguy")) return "Nguy hiểm";
    return "Nghi ngờ";
}

function fillActions(actions)
{
    const result = [...actions];
    for (const fallbackAction of DEFAULT_RESULT.actions)
    {
        if (result.length >= 3) break;
        if (!result.includes(fallbackAction)) result.push(fallbackAction);
    }
    return result.slice(0, 3);
}

function getHistory()
{
    try
    {
        const items = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
        return Array.isArray(items) ? items.slice(0, MAX_HISTORY) : [];
    } catch
    {
        return [];
    }
}

function addHistoryItem(item)
{
    const history = getHistory();
    const next = [item, ...history].slice(0, MAX_HISTORY);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
}

function clearHistory()
{
    localStorage.removeItem(HISTORY_KEY);
}

function setLoading(isLoading)
{
    loadingArea.classList.toggle("hidden", !isLoading);
}

function showMessage(text, isError = false)
{
    friendlyMessage.textContent = text;
    friendlyMessage.classList.toggle("error", isError);
}

function renderResult(message, result, rawText)
{
    resultArea.classList.remove("hidden");
    riskBadge.textContent = result.risk;
    riskBadge.className = `risk-badge ${riskClass(result.risk)}`;
    highlightedMessage.innerHTML = highlightQuotes(message, result.signs);

    signList.innerHTML = "";
    if (result.signs.length === 0)
    {
        const item = document.createElement("li");
        item.textContent = "Chưa phát hiện dấu hiệu lừa đảo rõ ràng.";
        signList.appendChild(item);
    } else
    {
        result.signs.forEach((sign) =>
        {
            const item = document.createElement("li");
            item.innerHTML = `<strong>${escapeHtml(sign.reason || "Dấu hiệu cần chú ý")}</strong>`;
            if (sign.quote) item.append(` - "${sign.quote}"`);
            signList.appendChild(item);
        });
    }

    actionList.innerHTML = "";
    result.actions.slice(0, 3).forEach((action) =>
    {
        const item = document.createElement("li");
        item.textContent = action;
        actionList.appendChild(item);
    });

    rawResponse.textContent = typeof rawText === "string" ? rawText : JSON.stringify(rawText, null, 2);
}

function renderHistory(history, onOpenItem)
{
    historyList.innerHTML = "";
    if (history.length === 0)
    {
        const empty = document.createElement("p");
        empty.className = "hint";
        empty.textContent = "Chưa có tin nào được kiểm tra.";
        historyList.appendChild(empty);
        return;
    }

    history.forEach((item) =>
    {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "history-item";
        button.innerHTML = `
            <strong>${escapeHtml(item.result?.risk || "Nghi ngờ")} - ${formatDate(item.checkedAt)}</strong>
            <span>${escapeHtml(shorten(item.message || ""))}</span>
        `;
        button.addEventListener("click", () => onOpenItem(item));
        historyList.appendChild(button);
    });
}

function riskClass(risk)
{
    if (risk === "An toàn") return "risk-safe";
    if (risk === "Nguy hiểm") return "risk-danger";
    return "risk-warning";
}

function highlightQuotes(message, signs)
{
    let html = escapeHtml(message);
    signs
        .map((sign) => sign.quote)
        .filter(Boolean)
        .sort((a, b) => b.length - a.length)
        .forEach((quote) =>
        {
            const escapedQuote = escapeHtml(quote);
            if (!escapedQuote || !html.includes(escapedQuote)) return;
            html = html.replaceAll(escapedQuote, `<mark>${escapedQuote}</mark>`);
        });
    return html;
}

function escapeHtml(value)
{
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function shorten(text)
{
    return text.length > 90 ? `${text.slice(0, 87)}...` : text;
}

function formatDate(value)
{
    if (!value) return "";
    return new Intl.DateTimeFormat("vi-VN", {
        hour: "2-digit",
        minute: "2-digit",
        day: "2-digit",
        month: "2-digit"
    }).format(new Date(value));
}

function updateCounter()
{
    charCount.textContent = `${input.value.length}/${MAX_LENGTH} ký tự`;
}

function refreshHistory()
{
    renderHistory(getHistory(), (item) =>
    {
        input.value = item.message;
        updateCounter();
        renderResult(item.message, item.result, item.rawText);
        showMessage("Đã mở lại kết quả cũ, không gọi Gemini thêm.");
        window.scrollTo({ top: 0, behavior: "smooth" });
    });
}

async function runCheck()
{
    const message = input.value.trim();
    showMessage("");

    if (!message)
    {
        showMessage("Bạn hãy dán nội dung tin nhắn trước khi kiểm tra.", true);
        input.focus();
        return;
    }

    if (message.length > MAX_LENGTH)
    {
        showMessage("Tin nhắn dài hơn 5000 ký tự. Bạn hãy rút gọn phần cần kiểm tra.", true);
        return;
    }

    setLoading(true);
    checkBtn.disabled = true;

    try
    {
        const rawText = await analyzeMessage(message);
        const result = parseDetectiveResult(rawText);
        renderResult(message, result, rawText);
        addHistoryItem({ message, result, rawText, checkedAt: new Date().toISOString() });
        refreshHistory();
        showMessage(result.usedFallback
            ? "AI trả về dữ liệu chưa đúng cấu trúc, ScamCheck đã dùng kết quả dự phòng."
            : "Đã phân tích xong.");
    } catch (error)
    {
        // server.js mới trả kèm error.friendlyMessage khi có lý do cụ thể
        // (ví dụ "AI từ chối phân tích vì lý do an toàn" / "...trùng lặp bản quyền").
        // Ưu tiên hiển thị đúng lý do này trước khi rơi vào các thông báo chung.
        if (error?.friendlyMessage)
        {
            showMessage(error.friendlyMessage, true);
            return;
        }

        const text = String(error?.message || "");
        if (text.includes("Thiếu cấu hình") || text.includes("missing_api_key"))
        {
            showMessage("Máy chủ chưa được cấu hình khóa Gemini.", true);
        } else if (text.includes("refused"))
        {
            showMessage("AI từ chối phân tích nội dung này. Bạn có thể thử rút gọn hoặc bỏ thông tin nhạy cảm.", true);
        } else if (text.includes("timeout"))
        {
            showMessage("Quá 30 giây chưa có kết quả. Bạn hãy thử lại sau ít phút.", true);
        } else
        {
            showMessage("Lỗi kết nối tới server. Hãy kiểm tra backend và file .env.", true);
        }
    } finally
    {
        setLoading(false);
        checkBtn.disabled = false;
    }
}

document.querySelectorAll("[data-sample]").forEach((button) =>
{
    button.addEventListener("click", () =>
    {
        input.value = sampleMessages[button.dataset.sample] || "";
        updateCounter();
        showMessage("Đã điền tin mẫu. Bạn có thể bấm Kiểm tra ngay.");
        input.focus();
    });
});

input.addEventListener("input", updateCounter);
checkBtn.addEventListener("click", runCheck);
clearBtn.addEventListener("click", () =>
{
    input.value = "";
    updateCounter();
    input.focus();
});

clearHistoryBtn.addEventListener("click", () =>
{
    clearHistory();
    refreshHistory();
    showMessage("Đã xóa lịch sử kiểm tra.");
});

themeToggle.addEventListener("click", () =>
{
    const current = document.documentElement.getAttribute("data-theme") || "light";
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(THEME_STORAGE, next);
    themeToggle.textContent = next === "dark" ? "☀" : "☾";
});

const savedTheme = localStorage.getItem(THEME_STORAGE) || "light";
document.documentElement.setAttribute("data-theme", savedTheme);
themeToggle.textContent = savedTheme === "dark" ? "☀" : "☾";
updateCounter();
refreshHistory();

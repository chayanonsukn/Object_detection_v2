// เก็บสถานะว่าตอนนี้โชว์อะไรอยู่บนจอ ('live' กล้องสด, 'image' ดูรูป, 'video' ดูคลิป)
let currentMode = 'live'; 

// ลงวันที่ให้ใบเสร็จตอนเริ่มเข้าเว็บ
document.getElementById('receipt-date').innerText = new Date().toLocaleDateString('th-TH', {
    year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit'
});

// ฟังก์ชันเอาไว้เปลี่ยนสีป้ายสถานะมุมซ้ายบนของกล้อง
function setStatus(status) {
    const badge = document.getElementById("status-badge");
    badge.className = "status-badge"; // reset classes
    if (status === 'live') {
        badge.classList.add('live');
        badge.innerHTML = '<span class="dot"></span> ไลฟ์ (Live)';
    } else if (status === 'paused') {
        badge.classList.add('paused');
        badge.innerHTML = '<span class="dot"></span> หยุดชั่วคราว (Paused)';
    } else if (status === 'upload') {
        badge.classList.add('upload');
        badge.innerHTML = '<span class="dot"></span> ตรวจสอบไฟล์ (File)';
    }
}

// ตอนกดปุ่มเริ่มสแกนสั่งให้เซิฟเวอร์ทำงาน
async function scan() {
    if (currentMode === 'image') return;
    await fetch('/scan', { method: 'POST' });
    setStatus('live');
}

// ตอนกดปุ่มให้หยุดสแกน
async function stopScan() {
    if (currentMode === 'image') return;
    await fetch('/stop_scan', { method: 'POST' });
    setStatus('paused');
}

// เอาไว้เช็คว่าข้อมูลใบเสร็จเปลี่ยนไปไหม จะได้ไม่ต้องโหลดแก้หน้าเว็บใหม่ถ้าเดิมๆ
let lastReceiptJSON = "{}";

// ฟังก์ชันสำหรับไปดึงใบเสร็จจากเซิฟเวอร์เพื่อโชว์บนหน้าเว็บตลอดเวลา
async function updateReceipt() {
    try {
        const res = await fetch('/receipt');
        const data = await res.json();
        const newJSON = JSON.stringify(data.items);

        // Only update DOM if things changed
        if (lastReceiptJSON !== newJSON) {
            lastReceiptJSON = newJSON;
            const items = document.getElementById("items");

            if (Object.keys(data.items).length === 0) {
                items.innerHTML = '<div class="empty-state">กรุณาสแกนสินค้า...</div>';
            } else {
                items.innerHTML = "";
                for (const key in data.items) {
                    const li = document.createElement("li");
                    li.innerHTML = `<span class="item-name">${key}</span> <span class="item-qty">x${data.items[key]}</span>`;
                    items.appendChild(li);
                }
            }
        }

        // Always up-to-date total (animations could be added here if desired)
        const totalEl = document.getElementById("total");
        if (totalEl.innerText !== data.total.toString()) {
            totalEl.innerText = data.total;
            totalEl.style.transform = "scale(1.2)";
            totalEl.style.transition = "transform 0.1s ease";
            setTimeout(() => {
                totalEl.style.transform = "scale(1)";
            }, 100);
        }
    } catch (err) {
        console.error("Error fetching receipt:", err);
    }
}

// ตั้งค่าให้ดึงใบเสร็จมาอัพเดทใหม่ทุกๆครึ่งวิ
let intervalId = setInterval(updateReceipt, 500);

// จัดการตอนผู้ใช้กดปุ่มชำระเงิน
async function checkout() {
    const totalAmount = document.getElementById("total").innerText;
    if (totalAmount === "0") return; // Basic validation

    await fetch('/checkout', { method: 'POST' });

    // Show modal
    document.getElementById("modal-total").innerText = totalAmount;
    document.getElementById("checkoutModal").classList.add("show");

    // UI clears implicitly via updateReceipt picking up empty server data
}

// ฟังก์ชันปิดป๊อปอัพหน้าชำระเงิน
function closeModal() {
    document.getElementById("checkoutModal").classList.remove("show");
}

// เช็คตอนผู้ใช้อัพโหลดรูปใหม่
document.getElementById("imageUpload").addEventListener("change", async function () {
    const file = this.files[0];
    if (!file) return;

    currentMode = 'image';
    setStatus('upload');
    const formData = new FormData();
    formData.append("image", file);

    await fetch('/upload_image', {
        method: 'POST',
        body: formData
    });

    document.getElementById("camera-feed").style.display = "none";
    document.getElementById("video-feed").style.display = "none";

    const imgFeed = document.getElementById("image-feed");
    imgFeed.style.display = "block";
    imgFeed.src = "/static/detected_image.jpg?t=" + new Date().getTime();
});

// เช็คตอนผู้ใช้อัพโหลดวิดีโอใหม่
document.getElementById("videoUpload").addEventListener("change", async function () {
    const file = this.files[0];
    if (!file) return;

    currentMode = 'video';
    setStatus('upload');
    const feed = document.getElementById("camera-feed");
    feed.style.cursor = "pointer";
    const formData = new FormData();
    formData.append("video", file);

    await fetch('/upload_video', {
        method: 'POST',
        body: formData
    });

    document.getElementById("camera-feed").style.display = "block";
    document.getElementById("image-feed").style.display = "none";
    document.getElementById("video-feed").style.display = "none";
});

// สำหรับกดปุ่ม 'รีเซ็ต' กลับไปเป็นกล้องสดตอนเข้ามาใหม่ๆ
async function resetView() {
    currentMode = 'live';
    await fetch('/reset', { method: 'POST' });
    setStatus('live');
    const feed = document.getElementById("camera-feed");
    feed.style.cursor = "default";
    feed.style.display = "block";
    document.getElementById("image-feed").style.display = "none";
    document.getElementById("video-feed").style.display = "none";
    document.getElementById("image-feed").src = "";
    document.getElementById("video-feed").src = "";
    document.getElementById("imageUpload").value = "";
    document.getElementById("videoUpload").value = "";
}

// ทำเผื่อให้ผู้ใช้กดคลิกตรงกล้องขณะเปิดวิดีโอ เพื่อหยุดหรือเล่นวิดีโอต่อ
document.getElementById("camera-feed").addEventListener("click", async function() {
    if (currentMode !== 'video') return;
    
    const res = await fetch('/toggle_play', { method: 'POST' });
    const data = await res.json();
    
    if (data.paused) {
        setStatus('paused');
    } else {
        setStatus('upload');
    }
});
from flask import Flask, render_template, Response, jsonify, request
from ultralytics import YOLO
import cv2
import os
import threading
import time

app = Flask(__name__)

# โหลดโมเดล YOLO ที่เทรนมาแล้ว
model = YOLO("Project_Peaung.v3-last.yolov8/runs/detect/train/weights/best.pt")

video_lock = threading.Lock()
# เปิดใช้งานกล้อง webcam
cap = cv2.VideoCapture(0)

# ราคาของสินค้าแต่ละชิ้น
prices = {
    "Calculator": 600,
    "Ruler": 20,
    "Correction fluid": 25,
    "Liquid tape": 30,
    "Board maker": 35
}

scan_enabled = True
is_webcam = True
receipt = {}
total_price = 0
video_paused = False

# ----- Functions -----

# ฟังก์ชันดึงชื่อและนับจำนวนของที่โมเดลกำลังเจอ
def count_objects(results):

    counts = {}

    for box in results[0].boxes:
        class_id = int(box.cls)
        class_name = model.names[class_id]

        counts[class_name] = counts.get(class_name,0)+1

    return counts

# ฟังก์ชันคำนวณเงินรวมของที่เจอ
def calculate_total(counts):

    total = 0

    for item,qty in counts.items():

        if item in prices:
            total += prices[item]*qty

    return total

# ฟังก์ชันเอาภาพมาทำการ detect หาของ แล้วคอยอัพเดทใบเสร็จ
def process_detection(frame):

    global receipt, total_price

    results = model(frame, conf=0.7, iou=0.5)

    counts = count_objects(results)

    total = calculate_total(counts)

    receipt = counts
    total_price = total

    annotated = results[0].plot()

    return annotated

# ----- Video Stream -----

# ฟังก์ชันดึงภาพแต่ละเฟรมจากกล้อง/วิดีโอส่งให้เว็บ
def generate_frames():
    global cap, is_webcam, video_paused

    while True:

        if not is_webcam and video_paused:
            time.sleep(0.1)
            continue

        with video_lock:
            if cap is None:
                success = False
            else:
                success, frame = cap.read()

        if not success:
            if not is_webcam:
                with video_lock:
                    if cap is not None:
                        cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                continue
            else:
                cv2.waitKey(100)
                continue

        # Resize video frames to prevent model throttling (max width 800)
        h, w = frame.shape[:2]
        if w > 800:
            scale = 800 / float(w)
            frame = cv2.resize(frame, (800, int(h * scale)))

        if is_webcam:
            frame = cv2.flip(frame, 1)

        if scan_enabled:
            annotated = process_detection(frame)
        else:
            if not is_webcam:
                time.sleep(0.03)
            annotated = frame
        
        ret, buffer = cv2.imencode('.jpg', annotated)
        frame = buffer.tobytes()

        yield (b'--frame\r\n'
               b'Content-Type: image/jpeg\r\n\r\n' + frame + b'\r\n')

# ----- Routes (ส่วนของ API และ Web) ----- 

# หน้าทางเข้าเว็บหลัก
@app.route('/')
def index():
    return render_template('index.html')

@app.route('/video')
def video():
    return Response(generate_frames(),
                    mimetype='multipart/x-mixed-replace; boundary=frame')

# API สำหรับตอนผู้ใช้กดปุ่ม 'สแกน'
@app.route('/scan', methods=['POST'])
def scan():
    global scan_enabled
    scan_enabled = True
    return "ok"

# API สำหรับตอนผู้ใช้กดปุ่ม 'หยุด'
@app.route('/stop_scan', methods=['POST'])
def stop_scan():
    global scan_enabled
    scan_enabled = False
    return "ok"

# ตอนกดปุ่ม 'ชำระเงิน' ให้รีเซ็ตใบเสร็จ
@app.route('/checkout', methods=['POST'])
def checkout():
    global receipt, total_price
    receipt = {}
    total_price = 0
    return "ok"

# ให้เว็บเรียกข้อมูลใบเสร็จเอาไปโชว์
@app.route('/receipt')
def get_receipt():
    return jsonify({
        "items": receipt,
        "total": total_price
    })

# ส่วนรับรูปที่อัพโหลดเข้ามาตรวจ
@app.route('/upload_image', methods=['POST'])
def upload_image():

    global receipt, total_price, scan_enabled
    scan_enabled = False

    file = request.files['image']
    os.makedirs("uploads", exist_ok=True)
    filepath = os.path.join("uploads", file.filename)

    file.save(filepath)

    frame = cv2.imread(filepath)

    annotated = process_detection(frame)

    annotated_path = os.path.join("static", "detected_image.jpg")
    cv2.imwrite(annotated_path, annotated)

    return "ok"

# ส่วนรับวิดีโอที่อัพโหลดเข้ามาเปลี่ยนแทนกล้อง
@app.route('/upload_video', methods=['POST'])
def upload_video():

    global cap, scan_enabled, is_webcam, video_paused

    file = request.files['video']
    os.makedirs("uploads", exist_ok=True)
    filepath = os.path.join("uploads", file.filename)

    file.save(filepath)

    with video_lock:
        if cap is not None:
            cap.release()

        cap = cv2.VideoCapture(filepath)
        is_webcam = False
        scan_enabled = True
        video_paused = False

    return "ok"

# เวลากดปุ่มรีเซ็ตทุกอย่าง ให้กลับไปเปิดกล้องปกติ
@app.route('/reset', methods=['POST'])
def reset():
    global cap, is_webcam, scan_enabled, receipt, total_price, video_paused
    with video_lock:
        if cap is not None:
            cap.release()
        cap = cv2.VideoCapture(0)
        is_webcam = True
        scan_enabled = True
        receipt = {}
        total_price = 0
        video_paused = False
    return "ok"

@app.route('/toggle_play', methods=['POST'])
def toggle_play():
    global video_paused
    if not is_webcam:
        video_paused = not video_paused
    return jsonify({"paused": video_paused})

# รันเซิฟเวอร์บนพอร์ต
if __name__ == "__main__":
    app.run(debug=True)
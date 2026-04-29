from flask import Flask, render_template, request, jsonify
from flask_socketio import SocketIO, emit, join_room, leave_room
import json
from datetime import datetime
import random
import io
import base64
import face_recognition
from PIL import Image
import numpy as np
from ai_engine import AIInterviewer, CVAnalyzer, JobMatcher, JobDatabase

app = Flask(__name__)
app.config['SECRET_KEY'] = 'your-secret-key-here'
socketio = SocketIO(app, cors_allowed_origins="*")

# Interview sessions storage
interview_sessions = {}
cv_analyses = {}  # Store CV analysis results

# Face recognition storage (non-persistent, only temporary per session)
reference_encodings = {}

# AI Interviewer class is now imported from ai_engine.py

# Routes
@app.route('/')
def index():
    return render_template('index.html')

@app.route('/api/roles')
def get_roles():
    # Get roles from the AI engine knowledge base
    from ai_engine import AdvancedAIEngine
    ai_engine = AdvancedAIEngine()
    return jsonify(list(ai_engine.knowledge_base.keys()) + ['general'])


# ===== Face Recognition Routes =====

def get_face_encoding_from_image(image_rgb):
    face_locations = face_recognition.face_locations(image_rgb)
    if len(face_locations) == 0:
        return None
    return face_recognition.face_encodings(image_rgb, known_face_locations=face_locations)[0]


@app.route('/upload_reference', methods=['POST'])
def upload_reference():
    session_id = request.form.get('sessionId', None)
    if 'reference_image' not in request.files:
        return jsonify({'success': False, 'message': 'File referensi tidak ada.'}), 400

    file = request.files['reference_image']
    if file.filename == '':
        return jsonify({'success': False, 'message': 'Nama file kosong.'}), 400

    try:
        image = face_recognition.load_image_file(file)
        encoding = get_face_encoding_from_image(image)
        if encoding is None:
            return jsonify({'success': False, 'message': 'Tidak terdeteksi wajah pada foto referensi.'}), 400

        if not session_id:
            return jsonify({'success': False, 'message': 'sessionId diperlukan.'}), 400

        reference_encodings[session_id] = encoding
        return jsonify({'success': True, 'message': 'Referensi tersimpan sementara.'})

    except Exception as e:
        return jsonify({'success': False, 'message': f'Terjadi error: {e}'}), 500


@app.route('/verify_face', methods=['POST'])
def verify_face():
    data = request.get_json(force=True)
    session_id = data.get('sessionId', None)
    if not session_id:
        return jsonify({'success': False, 'message': 'sessionId diperlukan.'}), 400

    if session_id not in reference_encodings:
        return jsonify({'success': False, 'message': 'Upload foto referensi dulu.'}), 400

    image_data = data.get('captured_image')
    if not image_data:
        return jsonify({'success': False, 'message': 'Data gambar tidak ditemukan.'}), 400

    try:
        header, encoded = image_data.split(',', 1)
        decoded = base64.b64decode(encoded)
        image = Image.open(io.BytesIO(decoded)).convert('RGB')
        image_np = np.array(image)

        capture_encoding = get_face_encoding_from_image(image_np)
        if capture_encoding is None:
            return jsonify({'success': False, 'match': False, 'message': 'Tidak terdeteksi wajah pada capture.'})

        reference_encoding = reference_encodings.pop(session_id, None)
        if reference_encoding is None:
            return jsonify({'success': False, 'match': False, 'message': 'Referensi tidak ditemukan saat verifikasi.'}), 400

        match = face_recognition.compare_faces([reference_encoding], capture_encoding, tolerance=0.5)[0]

        if match:
            return jsonify({'success': True, 'match': True, 'message': 'Verifikasi sukses. Silakan lanjut interview.'})
        else:
            return jsonify({'success': True, 'match': False, 'message': 'Wajah tidak cocok. Verifikasi gagal.'})

    except Exception as e:
        return jsonify({'success': False, 'message': f'Terjadi error: {e}'}), 500


# ===== CV WORKFLOW ROUTES =====

@app.route('/api/upload-cv', methods=['POST'])
def upload_cv():
    """Handle CV upload dan analysis"""
    try:
        data = request.get_json()
        cv_text = data.get('cvText', '')
        session_id = request.sid if hasattr(request, 'sid') else data.get('sessionId', 'temp')
        
        if not cv_text or len(cv_text.strip()) < 50:
            return jsonify({
                'status': 'error',
                'message': 'Please provide a detailed CV (at least 50 characters)'
            }), 400
        
        # Analyze CV
        analyzer = CVAnalyzer()
        cv_analysis = analyzer.analyze_cv_text(cv_text)
        
        # Store analysis
        cv_analyses[session_id] = cv_analysis
        
        return jsonify({
            'status': 'success',
            'message': 'CV uploaded and analyzed successfully',
            'analysis': cv_analysis,
            'sessionId': session_id
        }), 200
    
    except Exception as e:
        return jsonify({
            'status': 'error',
            'message': f'Error analyzing CV: {str(e)}'
        }), 500

@app.route('/api/analyze-cv', methods=['POST'])
def analyze_cv():
    """Get CV analysis details"""
    try:
        data = request.get_json()
        session_id = data.get('sessionId')
        
        if session_id and session_id in cv_analyses:
            analysis = cv_analyses[session_id]
            return jsonify({
                'status': 'success',
                'analysis': analysis
            }), 200
        else:
            return jsonify({
                'status': 'error',
                'message': 'No CV analysis found'
            }), 404
    
    except Exception as e:
        return jsonify({
            'status': 'error',
            'message': f'Error retrieving analysis: {str(e)}'
        }), 500

@app.route('/api/get-jobs', methods=['GET'])
def get_jobs():
    """Get all available jobs"""
    try:
        jobs = JobDatabase.get_all_jobs()
        return jsonify({
            'status': 'success',
            'jobs': jobs
        }), 200
    
    except Exception as e:
        return jsonify({
            'status': 'error',
            'message': f'Error retrieving jobs: {str(e)}'
        }), 500

@app.route('/api/recommended-jobs', methods=['POST'])
def recommended_jobs():
    """Get recommended jobs berdasarkan CV analysis"""
    try:
        data = request.get_json()
        session_id = data.get('sessionId')
        
        if not session_id or session_id not in cv_analyses:
            return jsonify({
                'status': 'error',
                'message': 'No CV analysis found. Please upload CV first.'
            }), 400
        
        cv_analysis = cv_analyses[session_id]
        
        # Get recommended jobs
        jobs = JobMatcher.get_recommended_jobs(cv_analysis, limit=5)
        
        return jsonify({
            'status': 'success',
            'recommended_jobs': jobs,
            'cv_summary': cv_analysis['summary']
        }), 200
    
    except Exception as e:
        return jsonify({
            'status': 'error',
            'message': f'Error getting recommendations: {str(e)}'
        }), 500

@app.route('/api/job-details/<int:job_id>', methods=['GET'])
def job_details(job_id):
    """Get detail dari specific job"""
    try:
        jobs = JobDatabase.get_all_jobs()
        job = next((j for j in jobs if j['id'] == job_id), None)
        
        if job:
            return jsonify({
                'status': 'success',
                'job': job
            }), 200
        else:
            return jsonify({
                'status': 'error',
                'message': 'Job not found'
            }), 404
    
    except Exception as e:
        return jsonify({
            'status': 'error',
            'message': f'Error retrieving job: {str(e)}'
        }), 500

# ===== HELPER FUNCTIONS =====

def determine_role_from_job(job_title, default_role='general'):
    """Map job title ke interview role"""
    job_title_lower = job_title.lower()
    
    if 'developer' in job_title_lower or 'engineer' in job_title_lower:
        if 'devops' in job_title_lower:
            return 'software-developer'  # DevOps questions similar to developer
        elif 'frontend' in job_title_lower or 'ui' in job_title_lower:
            return 'software-developer'
        elif 'backend' in job_title_lower or 'full stack' in job_title_lower:
            return 'software-developer'
        else:
            return 'software-developer'
    elif 'data scientist' in job_title_lower or 'data' in job_title_lower:
        return 'data-scientist'
    elif 'product manager' in job_title_lower or 'product' in job_title_lower:
        return 'product-manager'
    elif 'qa' in job_title_lower or 'quality' in job_title_lower or 'tester' in job_title_lower:
        return 'software-developer'  # QA uses developer-like questions
    else:
        return default_role

# Socket.IO events
@socketio.on('connect')
def handle_connect():
    print(f'Client connected: {request.sid}')

@socketio.on('disconnect')
def handle_disconnect():
    print(f'Client disconnected: {request.sid}')
    if request.sid in interview_sessions:
        del interview_sessions[request.sid]
    if request.sid in cv_analyses:
        del cv_analyses[request.sid]

@socketio.on('start-interview')
def handle_start_interview(data):
    role = data.get('role', 'general')
    candidate_name = data.get('candidateName', 'Candidate')
    job_id = data.get('jobId', None)  # Job ID jika dipilih dari rekomendasi
    
    # Get job title jika job_id diberikan
    job_title = role
    if job_id:
        jobs = JobDatabase.get_all_jobs()
        job = next((j for j in jobs if j['id'] == job_id), None)
        if job:
            job_title = job['title']
            # Map job title ke closest role untuk interview
            role = determine_role_from_job(job_title, role)
    
    # Create new interviewer instance
    interviewer = AIInterviewer(role)
    
    # Store session
    interview_sessions[request.sid] = {
        'interviewer': interviewer,
        'candidateName': candidate_name,
        'jobId': job_id,
        'jobTitle': job_title,
        'role': role,
        'startTime': datetime.now(),
        'status': 'active'
    }
    
    # Get first question
    first_question = interviewer.get_next_question()
    
    emit('interview-started', {
        'message': f'Welcome {candidate_name}! Let\'s begin your interview for {job_title}.',
        'firstQuestion': first_question,
        'jobTitle': job_title,
        'role': role
    })

@socketio.on('submit-answer')
def handle_submit_answer(data):
    session = interview_sessions.get(request.sid)
    if not session:
        emit('error', {'message': 'No active interview session found.'})
        return
    
    answer = data.get('answer', '')
    question = data.get('question', '')
    
    if not answer or len(answer.strip()) < 10:
        emit('error', {'message': 'Please provide a detailed answer (at least 10 characters).'})
        return
    
    # Evaluate answer
    evaluation = session['interviewer'].evaluate_answer(answer, question)
    emit('answer-evaluated', evaluation)
    
    # Get next question
    next_question = session['interviewer'].get_next_question()
    if next_question:
        emit('next-question', next_question)
    else:
        # Interview completed
        summary = session['interviewer'].get_interview_summary()
        session['status'] = 'completed'
        session['endTime'] = datetime.now()
        session['summary'] = summary
        
        emit('interview-completed', summary)

@socketio.on('request-feedback')
def handle_request_feedback():
    session = interview_sessions.get(request.sid)
    if session and session.get('status') == 'completed':
        emit('interview-feedback', session['summary'])

if __name__ == '__main__':
    print("🚀 Starting AI Interview System...")
    print("📱 Open http://127.0.0.1:5000 in your browser")
    print("🤖 AI Interview System is ready!")
    
    socketio.run(app, host='127.0.0.1', port=8000, debug=True)

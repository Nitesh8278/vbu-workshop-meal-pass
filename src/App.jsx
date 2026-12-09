import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { QRCodeSVG } from 'qrcode.react';
import { Html5Qrcode } from 'html5-qrcode';
import { supabase } from './supabaseClient';
import {
  Upload,
  QrCode,
  Printer,
  CheckCircle2,
  XCircle,
  Users,
  BarChart3,
  Download,
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  Lock,
  Eye,
  Camera
} from 'lucide-react';

// Set your 3-Day Workshop dates here (YYYY-MM-DD format)
const VALID_WORKSHOP_DATES = ['2026-12-08', '2026-12-09', '2026-12-10'];
const ADMIN_ACCESS_PASSWORD = 'VBU@2026'; // Change your admin password here
const CARDS_PER_BATCH = 200; // Renders/prints 200 cards per batch to prevent browser lag

export default function App() {
  const [activeTab, setActiveTab] = useState('admin'); // 'admin' | 'scanner' | 'dashboard'
  const [students, setStudents] = useState([]);
  const [scanLogs, setScanLogs] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [currentBatch, setCurrentBatch] = useState(1);
  const [uploading, setUploading] = useState(false);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Single-Scan Camera States
  const [scanResult, setScanResult] = useState(null);
  const [isCameraRunning, setIsCameraRunning] = useState(false);
  const [cameraError, setCameraError] = useState('');

  // Admin Access (ID Cards + Excel Upload) Password States
  const [isAdminUnlocked, setIsAdminUnlocked] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [passwordError, setPasswordError] = useState('');

  const html5QrRef = useRef(null);
  const isProcessingRef = useRef(false);
  const fileInputRef = useRef(null);

  useEffect(() => {
    fetchAllStudents();
    fetchAllScanLogs();
  }, []);

  // Stop camera automatically if user switches away from Scanner tab
  useEffect(() => {
    if (activeTab !== 'scanner') {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [activeTab]);

  // Fetch up to 5,000 students cleanly bypassing Supabase's 1,000-row default limit
  async function fetchAllStudents() {
    let allRows = [];
    let from = 0;
    const step = 1000;

    while (true) {
      const { data, error } = await supabase
        .from('students')
        .select('*')
        .order('roll_no', { ascending: true })
        .range(from, from + step - 1);

      if (error || !data || data.length === 0) break;
      allRows = [...allRows, ...data];
      if (data.length < step) break;
      from += step;
    }
    setStudents(allRows);
  }

  // Fetch all scan logs cleanly (supports 10,000+ scans)
  async function fetchAllScanLogs() {
    setLoadingLogs(true);
    let allLogs = [];
    let from = 0;
    const step = 1000;

    while (true) {
      const { data, error } = await supabase
        .from('meal_scans')
        .select(`
          scan_id,
          scan_date,
          scan_time,
          students (
            roll_no,
            name,
            department
          )
        `)
        .order('scan_time', { ascending: false })
        .range(from, from + step - 1);

      if (error || !data || data.length === 0) break;
      allLogs = [...allLogs, ...data];
      if (data.length < step) break;
      from += step;
    }
    setScanLogs(allLogs);
    setLoadingLogs(false);
  }

  // Stop & clean up camera
  const stopCamera = async () => {
    if (html5QrRef.current) {
      try {
        await html5QrRef.current.stop();
        await html5QrRef.current.clear();
      } catch {
        // Ignore stop errors if already stopped
      }
      html5QrRef.current = null;
    }
    setIsCameraRunning(false);
  };

  // Start camera for ONE scan, then auto-stop and show alert
  const startSingleScan = async () => {
    setScanResult(null);
    setCameraError('');
    isProcessingRef.current = false;

    await stopCamera();
    setIsCameraRunning(true);

    // Wait briefly for #qr-reader div to render
    setTimeout(async () => {
      try {
        const qr = new Html5Qrcode('qr-reader');
        html5QrRef.current = qr;

        await qr.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          async (decodedText) => {
            if (isProcessingRef.current) return;
            isProcessingRef.current = true;

            // Immediately stop camera once QR is captured
            await stopCamera();

            const { data, error } = await supabase.rpc('verify_and_log_meal', {
              p_qr_token: decodedText.trim(),
              p_valid_dates: VALID_WORKSHOP_DATES,
            });

            if (error) {
              setScanResult({ status: 'error', message: 'Network Error: ' + error.message });
            } else {
              setScanResult(data);
              if (data?.status === 'success') {
                fetchAllScanLogs();
              }
            }
          },
          () => {}
        );
      } catch (err) {
        setIsCameraRunning(false);
        setCameraError(
          'Camera permission denied or unavailable. Please allow camera access in browser settings and try again.'
        );
      }
    }, 100);
  };

  // Unlocks ID Cards & Excel Upload after verifying admin password
  const handlePasswordSubmit = (e) => {
    e.preventDefault();
    if (passwordInput === ADMIN_ACCESS_PASSWORD) {
      setIsAdminUnlocked(true);
      setShowPasswordModal(false);
      setPasswordInput('');
      setPasswordError('');
    } else {
      setPasswordError('Incorrect password! Please enter the authorized admin password.');
    }
  };

  // Handle Google Form Excel Upload (.xlsx / .csv)
  const handleExcelUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    setUploading(true);
    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const bstr = evt.target.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(ws);

        const formatted = rows
          .map((row) => {
            const roll = String(row.Roll_No || row['Roll No'] || row.roll_no || '').trim();
            const name = String(row.Name || row['Full Name'] || row.name || '').trim();
            const dept = String(row.Department || row.Course || row.department || 'General').trim();
            const token = `VBU-WS-${roll}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
            return { roll_no: roll, name, department: dept, qr_token: token };
          })
          .filter((item) => item.roll_no && item.name);

        if (formatted.length === 0) {
          alert('No valid student records found. Please verify the Roll_No and Name columns in your Excel file.');
          setUploading(false);
          return;
        }

        for (let i = 0; i < formatted.length; i += 500) {
          const chunk = formatted.slice(i, i + 500);
          const { error } = await supabase
            .from('students')
            .upsert(chunk, { onConflict: 'roll_no', ignoreDuplicates: true });
          if (error) throw error;
        }

        alert(`Successfully synced ${formatted.length} students!`);
        setCurrentBatch(1);
        fetchAllStudents();
      } catch (err) {
        alert('Upload Error: ' + err.message);
      }
      setUploading(false);
      e.target.value = '';
    };
    reader.readAsBinaryString(file);
  };

  // Export Live Meal Scan Report to Excel
  const handleExportExcel = () => {
    if (scanLogs.length === 0) {
      alert('No meal scan records found to export.');
      return;
    }

    const reportRows = scanLogs.map((log, index) => ({
      'S.No': index + 1,
      'Roll No': log.students?.roll_no || 'N/A',
      'Student Name': log.students?.name || 'N/A',
      'Department': log.students?.department || 'N/A',
      'Scan Date': log.scan_date,
      'Scan Time': new Date(log.scan_time).toLocaleTimeString('en-IN'),
    }));

    const worksheet = XLSX.utils.json_to_sheet(reportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Meal_Scan_Logs');
    XLSX.writeFile(workbook, `Workshop_Meal_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  // Filtered students for quick search
  const filteredStudents = students.filter(
    (s) =>
      s.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.roll_no.toLowerCase().includes(searchQuery.toLowerCase()) ||
      s.department.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Batch pagination logic
  const totalBatches = Math.max(1, Math.ceil(filteredStudents.length / CARDS_PER_BATCH));
  const safeBatch = Math.min(currentBatch, totalBatches);
  const startIndex = (safeBatch - 1) * CARDS_PER_BATCH;
  const currentBatchStudents = filteredStudents.slice(startIndex, startIndex + CARDS_PER_BATCH);

  // Daily meal counts summary
  const dailyCounts = VALID_WORKSHOP_DATES.map((dateStr) => ({
    date: dateStr,
    count: scanLogs.filter((log) => log.scan_date === dateStr).length,
  }));

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Navbar */}
      <header className="bg-indigo-950 text-white p-4 shadow-md no-print">
        <div className="max-w-6xl mx-auto flex flex-wrap justify-between items-center gap-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight">VBU Workshop ID & Meal Pass System</h1>
            <p className="text-xs text-indigo-300">
              Valid Dates: {VALID_WORKSHOP_DATES.join(' | ')} • Max 3 Meals/Day
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setActiveTab('admin')}
              className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition ${
                activeTab === 'admin' ? 'bg-white text-indigo-950 shadow' : 'bg-indigo-900 text-indigo-100 hover:bg-indigo-800'
              }`}
            >
              <Users size={17} /> ID Cards ({students.length})
            </button>
            <button
              onClick={() => setActiveTab('scanner')}
              className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition ${
                activeTab === 'scanner' ? 'bg-emerald-400 text-slate-950 shadow' : 'bg-indigo-900 text-indigo-100 hover:bg-indigo-800'
              }`}
            >
              <QrCode size={17} /> Food Scanner
            </button>
            <button
              onClick={() => {
                setActiveTab('dashboard');
                fetchAllScanLogs();
              }}
              className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition ${
                activeTab === 'dashboard' ? 'bg-amber-400 text-slate-950 shadow' : 'bg-indigo-900 text-indigo-100 hover:bg-indigo-800'
              }`}
            >
              <BarChart3 size={17} /> Live Report ({scanLogs.length})
            </button>
          </div>
        </div>
      </header>

      {/* ADMIN PASSWORD POPUP */}
      {showPasswordModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50 no-print">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl border border-slate-200">
            <div className="flex items-center gap-2 text-indigo-900 font-bold text-lg mb-1">
              <Lock size={20} /> Admin Verification Required
            </div>
            <p className="text-xs text-slate-500 mb-4">
              Please enter the admin password to view ID cards and upload student Excel files.
            </p>
            <form onSubmit={handlePasswordSubmit} className="space-y-3">
              <input
                type="password"
                autoFocus
                placeholder="Enter Admin Password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                className="w-full px-3.5 py-2 border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
              {passwordError && (
                <p className="text-xs text-rose-600 font-medium">{passwordError}</p>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setShowPasswordModal(false);
                    setPasswordInput('');
                    setPasswordError('');
                  }}
                  className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg text-sm font-medium bg-indigo-600 hover:bg-indigo-700 text-white"
                >
                  Unlock
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TAB 1: ADMIN EXCEL IMPORT & ID CARD GENERATOR */}
      {activeTab === 'admin' && (
        <main className="max-w-6xl mx-auto p-6">
          {!isAdminUnlocked ? (
            <div className="bg-white rounded-2xl p-10 text-center border border-slate-200 shadow-sm max-w-md mx-auto mt-8 no-print">
              <div className="w-12 h-12 bg-indigo-100 text-indigo-700 rounded-full flex items-center justify-center mx-auto mb-3">
                <Lock size={24} />
              </div>
              <h2 className="text-lg font-bold text-slate-800">ID Cards & Excel Upload Locked</h2>
              <p className="text-sm text-slate-500 mt-1 mb-5">
                Student ID cards and Excel upload controls are protected. Click below and enter the admin password to view ID cards.
              </p>
              <button
                type="button"
                onClick={() => setShowPasswordModal(true)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-lg inline-flex items-center gap-2 text-sm font-medium shadow-sm"
              >
                <Eye size={17} /> Show ID Cards
              </button>
            </div>
          ) : (
            <>
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 mb-6 flex flex-wrap items-center justify-between gap-4 no-print">
                <div>
                  <h2 className="font-bold text-lg text-slate-800">1. Upload Google Form Excel (.xlsx / .csv)</h2>
                  <p className="text-sm text-slate-500">
                    Columns required: <b>Roll_No</b>, <b>Name</b>, <b>Department</b> (Supports 3,000+ students)
                  </p>
                </div>
                <div className="flex flex-wrap gap-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleExcelUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current && fileInputRef.current.click()}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-lg cursor-pointer flex items-center gap-2 text-sm font-medium shadow-sm"
                  >
                    <Upload size={17} />
                    {uploading ? 'Syncing Data...' : 'Import Excel File'}
                  </button>
                  <button
                    onClick={() => window.print()}
                    className="bg-slate-800 hover:bg-slate-900 text-white px-4 py-2.5 rounded-lg flex items-center gap-2 text-sm font-medium shadow-sm"
                  >
                    <Printer size={17} /> Print Batch {safeBatch} ({currentBatchStudents.length} Cards)
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsAdminUnlocked(false)}
                    className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 px-3.5 py-2.5 rounded-lg flex items-center gap-1.5 text-sm font-medium"
                  >
                    <Lock size={15} /> Lock ID Cards
                  </button>
                </div>
              </div>

              {/* Search & Batch Pagination Controls */}
              <div className="mb-5 flex flex-wrap items-center justify-between gap-4 no-print">
                <div className="relative w-full max-w-md">
                  <Search className="absolute left-3 top-2.5 text-slate-400" size={18} />
                  <input
                    type="text"
                    placeholder="Search student by Name, Roll No, or Dept..."
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setCurrentBatch(1);
                    }}
                    className="w-full pl-10 pr-4 py-2 bg-white border border-slate-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                {filteredStudents.length > 0 && (
                  <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-lg border border-slate-300 text-sm">
                    <button
                      disabled={safeBatch <= 1}
                      onClick={() => setCurrentBatch((b) => Math.max(1, b - 1))}
                      className="p-1 rounded hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ChevronLeft size={18} />
                    </button>
                    <span className="font-medium text-slate-700">
                      Batch {safeBatch} of {totalBatches} (Showing {startIndex + 1}–{Math.min(startIndex + CARDS_PER_BATCH, filteredStudents.length)} of {filteredStudents.length})
                    </span>
                    <button
                      disabled={safeBatch >= totalBatches}
                      onClick={() => setCurrentBatch((b) => Math.min(totalBatches, b + 1))}
                      className="p-1 rounded hover:bg-slate-100 disabled:opacity-40"
                    >
                      <ChevronRight size={18} />
                    </button>
                  </div>
                )}
              </div>

              {currentBatchStudents.length === 0 ? (
                <div className="bg-white rounded-xl p-12 text-center border border-dashed border-slate-300 no-print">
                  <p className="text-slate-500 font-medium">
                    No student records found. Click <b>"Import Excel File"</b> above to upload <code>sample_students.xlsx</code>.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 print-grid">
                  {currentBatchStudents.map((stu) => (
                    <div
                      key={stu.student_id}
                      className="id-card-pair bg-white border-2 border-slate-300 rounded-xl p-4 shadow-sm flex gap-4 justify-between"
                    >
                      {/* FRONT SIDE */}
                      <div className="w-1/2 border-r border-dashed border-slate-300 pr-3 flex flex-col justify-between">
                        <div>
                          <span className="text-[10px] font-bold uppercase tracking-wider bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded">
                            Participant ID
                          </span>
                          <h3 className="font-bold text-sm mt-2 text-indigo-950">3-DAY TECH WORKSHOP</h3>
                          <p className="text-[11px] text-slate-500">Vinoba Bhave University, Hazaribagh</p>
                        </div>
                        <div className="my-3 space-y-1">
                          <p className="text-sm font-bold text-slate-900">{stu.name}</p>
                          <p className="text-xs text-slate-600">
                            Roll No: <span className="font-semibold">{stu.roll_no}</span>
                          </p>
                          <p className="text-xs text-slate-600">Dept: {stu.department}</p>
                        </div>
                        <p className="text-[10px] text-slate-400">Authorized Coordinator</p>
                      </div>

                      {/* BACK SIDE (FOOD QR PASS) */}
                      <div className="w-1/2 pl-2 flex flex-col items-center justify-center text-center">
                        <p className="text-xs font-bold text-emerald-700 mb-1">OFFICIAL FOOD PASS</p>
                        <div className="p-2 bg-white border border-slate-200 rounded-lg">
                          <QRCodeSVG value={stu.qr_token} size={96} />
                        </div>
                        <p className="text-[10px] font-mono text-slate-500 mt-1">{stu.qr_token}</p>
                        <p className="text-[9px] text-slate-400 mt-0.5">Valid 3 Days • Max 3 Scans/Day</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </main>
      )}

      {/* TAB 2: SINGLE-SCAN VOLUNTEER QR SCANNER */}
      {activeTab === 'scanner' && (
        <main className="max-w-md mx-auto p-6">
          <div className="bg-white p-6 rounded-2xl shadow-lg border border-slate-200 text-center">
            <h2 className="text-xl font-bold mb-1">Food Counter QR Scanner</h2>
            <p className="text-xs text-slate-500 mb-5">
              Tap Scan QR Code, scan one pass, and review the confirmation alert
            </p>

            {/* Camera View (Active only while scanning) */}
            {isCameraRunning && (
              <div className="space-y-3">
                <div
                  id="qr-reader"
                  className="overflow-hidden rounded-xl border-2 border-indigo-500 bg-slate-900 min-h-[250px]"
                ></div>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="w-full py-2 rounded-lg text-xs font-medium text-slate-600 bg-slate-100 hover:bg-slate-200"
                >
                  Cancel Scan
                </button>
              </div>
            )}

            {/* Start Scan Button (When camera is off and no result shown yet) */}
            {!isCameraRunning && !scanResult && (
              <div className="py-8 px-4 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50">
                <QrCode className="mx-auto text-indigo-600 mb-3" size={44} />
                <p className="text-sm text-slate-600 mb-4">
                  Camera is currently off. Press the button below to scan a student's meal pass.
                </p>
                <button
                  type="button"
                  onClick={startSingleScan}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-3 px-5 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 shadow-sm"
                >
                  <Camera size={18} /> Scan QR Code
                </button>
              </div>
            )}

            {/* Camera Error Message */}
            {cameraError && (
              <div className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 text-xs font-medium">
                {cameraError}
              </div>
            )}

            {/* Automatic Success / Error Alert Card + Scan Next Button */}
            {!isCameraRunning && scanResult && (
              <div className="space-y-4">
                <div
                  className={`p-5 rounded-xl border-2 flex flex-col items-center gap-2 text-center ${
                    scanResult.status === 'success'
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
                      : 'bg-rose-50 border-rose-500 text-rose-950'
                  }`}
                >
                  {scanResult.status === 'success' ? (
                    <CheckCircle2 className="text-emerald-600" size={42} />
                  ) : (
                    <XCircle className="text-rose-600" size={42} />
                  )}
                  <p className="text-base font-extrabold uppercase tracking-wide">
                    {scanResult.status === 'success' ? 'Scan Successful' : 'Scan Rejected'}
                  </p>
                  <p className="font-semibold text-sm">{scanResult.message}</p>
                </div>

                <button
                  type="button"
                  onClick={startSingleScan}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-3 px-5 rounded-xl font-semibold text-sm flex items-center justify-center gap-2 shadow-sm"
                >
                  <Camera size={18} /> Scan Next Student
                </button>
              </div>
            )}
          </div>
        </main>
      )}

      {/* TAB 3: LIVE MEAL DASHBOARD & EXCEL EXPORT */}
      {activeTab === 'dashboard' && (
        <main className="max-w-6xl mx-auto p-6">
          <div className="flex flex-wrap justify-between items-center gap-4 mb-6">
            <div>
              <h2 className="text-xl font-bold text-slate-800">Live Meal Distribution Dashboard</h2>
              <p className="text-sm text-slate-500">Real-time meal counts across all 3 workshop days</p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={fetchAllScanLogs}
                className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 px-4 py-2 rounded-lg flex items-center gap-2 text-sm font-medium"
              >
                <RefreshCw size={16} className={loadingLogs ? 'animate-spin' : ''} /> Refresh
              </button>
              <button
                onClick={handleExportExcel}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg flex items-center gap-2 text-sm font-medium shadow-sm"
              >
                <Download size={16} /> Export Logs (.xlsx)
              </button>
            </div>
          </div>

          {/* 3-Day Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            {dailyCounts.map((day, idx) => (
              <div key={day.date} className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
                <p className="text-xs font-bold uppercase text-indigo-600">Day {idx + 1} ({day.date})</p>
                <p className="text-3xl font-extrabold text-slate-900 mt-1">{day.count}</p>
                <p className="text-xs text-slate-500 mt-1">Total Meals Served</p>
              </div>
            ))}
          </div>

          {/* Recent Scan Logs Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-200 font-bold text-slate-800 flex justify-between items-center">
              <span>Recent Meal Scans (Total: {scanLogs.length})</span>
              {scanLogs.length > 200 && (
                <span className="text-xs font-normal text-slate-500">Showing latest 200 (Export Excel for full list)</span>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="p-3">Roll No</th>
                    <th className="p-3">Student Name</th>
                    <th className="p-3">Department</th>
                    <th className="p-3">Date</th>
                    <th className="p-3">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scanLogs.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="p-6 text-center text-slate-400">
                        No meal scans recorded yet.
                      </td>
                    </tr>
                  ) : (
                    scanLogs.slice(0, 200).map((log) => (
                      <tr key={log.scan_id} className="hover:bg-slate-50">
                        <td className="p-3 font-semibold">{log.students?.roll_no}</td>
                        <td className="p-3">{log.students?.name}</td>
                        <td className="p-3">{log.students?.department}</td>
                        <td className="p-3">{log.scan_date}</td>
                        <td className="p-3 text-slate-500">
                          {new Date(log.scan_time).toLocaleTimeString('en-IN')}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      )}
    </div>
  );
}
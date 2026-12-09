-- ============================================================================
-- VBU WORKSHOP ID CARD & MEAL PASS SYSTEM - SUPABASE SETUP (3,000+ STUDENTS)
-- ============================================================================

-- 1. Students Table (Indexed for instant lookup)
CREATE TABLE IF NOT EXISTS students (
  student_id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  roll_no TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  department TEXT NOT NULL,
  qr_token TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_students_qr_token ON students(qr_token);

-- 2. Meal Scans Table
CREATE TABLE IF NOT EXISTS meal_scans (
  scan_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id UUID REFERENCES students(student_id) ON DELETE CASCADE,
  scan_date DATE NOT NULL DEFAULT CURRENT_DATE,
  scan_time TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_meal_scans_daily ON meal_scans(student_id, scan_date);

-- 3. Atomic RPC Function (Enforces 3-Day Validity & Max 3 Scans/Day with Row Lock)
CREATE OR REPLACE FUNCTION verify_and_log_meal(
  p_qr_token TEXT,
  p_valid_dates DATE[]
)
RETURNS JSON
LANGUAGE plpgsql
AS $$
DECLARE
  v_student RECORD;
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Kolkata')::DATE;
  v_scan_count INT;
BEGIN
  -- Check 1: Workshop 3-Day Validity
  IF NOT (v_today = ANY(p_valid_dates)) THEN
    RETURN json_build_object(
      'status', 'error',
      'message', 'EXPIRED / INVALID DATE! Today (' || v_today || ') is not a valid workshop day.'
    );
  END IF;

  -- Check 2: Find Student
  SELECT * INTO v_student FROM students WHERE qr_token = p_qr_token;
  IF NOT FOUND THEN
    RETURN json_build_object('status', 'error', 'message', 'INVALID QR! Student not found in database.');
  END IF;

  -- Lock student row briefly to prevent simultaneous double-scan race condition
  PERFORM 1 FROM students WHERE student_id = v_student.student_id FOR UPDATE;

  -- Check 3: Daily Limit (Max 3 Scans/Day)
  SELECT COUNT(*) INTO v_scan_count
  FROM meal_scans
  WHERE student_id = v_student.student_id AND scan_date = v_today;

  IF v_scan_count >= 3 THEN
    RETURN json_build_object(
      'status', 'error',
      'message', 'LIMIT REACHED (3/3)! ' || v_student.name || ' (' || v_student.roll_no || ') already scanned 3 times today.'
    );
  END IF;

  -- Insert Valid Scan
  INSERT INTO meal_scans (student_id, scan_date) VALUES (v_student.student_id, v_today);

  RETURN json_build_object(
    'status', 'success',
    'message', 'ALLOWED (' || (v_scan_count + 1) || '/3 Today) - ' || v_student.name || ' (' || v_student.roll_no || ')'
  );
END;
$$;

-- Enable Row Level Security & Public Policies for Workshop App
ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE meal_scans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all on students" ON students;
CREATE POLICY "Allow all on students" ON students FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow all on meal_scans" ON meal_scans;
CREATE POLICY "Allow all on meal_scans" ON meal_scans FOR ALL USING (true) WITH CHECK (true);

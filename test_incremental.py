import os
import json
import shutil
from pathlib import Path

# Mocking the constants and required functions from the helper
CLEAN_FOLDER = "test_clean_folder"

def ensure_dir(p):
    Path(p).mkdir(parents=True, exist_ok=True)

def save_json(p, obj):
    ensure_dir(os.path.dirname(p))
    with open(p, 'w', encoding='utf8') as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)

def load_json(p):
    with open(p, 'r', encoding='utf8') as f:
        return json.load(f)

def safe_float(s):
    try:
        return float(s)
    except:
        return None

# Import the actual function to test (we'll need to handle imports carefully in the real environment)
# For this verification script, I will copy the logic directly to ensure it runs independently in the workspace
def load_history_incremental_test(history=None, clean_folder=CLEAN_FOLDER):
    if history is None:
        history = {}
    
    latest_date = ""
    for sid, lst in history.items():
        if lst:
            last_rec = lst[-1]
            d = last_rec.get('date', '').replace('-', '')
            if d > latest_date:
                latest_date = d

    print(f"Latest date in history: {latest_date}")

    files = sorted([f for f in os.listdir(clean_folder) if f.endswith('_clean.json')])
    new_files = [f for f in files if os.path.splitext(f)[0].replace('_clean','') > latest_date]

    print(f"New files found: {new_files}")

    for fname in new_files:
        date_str = os.path.splitext(fname)[0].replace('_clean','')
        path = os.path.join(clean_folder, fname)
        raw = load_json(path)
        fields_str = raw.get('fields', '')
        field_list = [x.strip() for x in fields_str.split(',')]
        idx_map = {name: i for i, name in enumerate(field_list)}
        json_google = raw.get('jsonGoogle', {})
        current_date_in_file = raw.get('date', date_str)

        for sid, line in json_google.items():
            parts = [p.strip() for p in str(line).split(',')]
            rec = {'date': current_date_in_file}
            if 'Close' in idx_map: rec['Close'] = safe_float(parts[idx_map['Close']])
            sid_s = str(sid)
            if sid_s not in history: history[sid_s] = []
            history[sid_s].append(rec)

    for sid in history:
        history[sid] = sorted(history[sid], key=lambda r: r.get('date', ''))
    
    return history

# Setup test environment
test_path = os.path.join(os.getcwd(), CLEAN_FOLDER)
if os.path.exists(test_path):
    shutil.rmtree(test_path)
ensure_dir(test_path)

# Create mock data files
file1 = {
    "date": "20251114",
    "fields": "Date, Close",
    "jsonGoogle": {"1101": "2025-11-14, 50.5"}
}
save_json(os.path.join(test_path, "20251114_clean.json"), file1)

file2 = {
    "date": "20251115",
    "fields": "Date, Close",
    "jsonGoogle": {"1101": "2025-11-15, 51.2"}
}
save_json(os.path.join(test_path, "20251115_clean.json"), file2)

file3 = {
    "date": "20251116",
    "fields": "Date, Close",
    "jsonGoogle": {"1101": "2025-11-16, 52.0"}
}
save_json(os.path.join(test_path, "20251116_clean.json"), file3)

# Test 1: Load from empty
print("--- Test 1: Empty History ---")
h1 = load_history_incremental_test(None, test_path)
print(f"History length for 1101: {len(h1['1101'])}")
assert len(h1['1101']) == 3

# Test 2: Incremental load
print("\n--- Test 2: Incremental Load ---")
initial_h = {"1101": [{"date": "20251114", "Close": 50.5}]}
h2 = load_history_incremental_test(initial_h, test_path)
print(f"History length for 1101: {len(h2['1101'])}")
for r in h2['1101']:
    print(f"Date: {r['date']}, Close: {r['Close']}")
assert len(h2['1101']) == 3
assert h2['1101'][1]['date'] == "20251115"
assert h2['1101'][2]['date'] == "20251116"

# Test 3: No new files
print("\n--- Test 3: No New Files ---")
h3 = load_history_incremental_test(h2, test_path)
print(f"History length for 1101: {len(h3['1101'])}")
assert len(h3['1101']) == 3

print("\nAll tests passed!")
shutil.rmtree(test_path)

import fs from 'fs';
import path from 'path';
import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import { db, UPLOAD_DIR } from './db.ts';
import { gradeQuestion, recalculateAttemptTotals, type DbOptionRow, type DbQuestionRow } from './grading.ts';

async function generateReviewPdf(
  storedName: string,
  title: string,
  subtitle: string,
  pages: Array<{ heading: string; lines: string[] }>
): Promise<{ sizeBytes: number; url: string }> {
  const filePath = path.resolve(UPLOAD_DIR, storedName);
  const url = `/api/uploads/${storedName}`;

  if (fs.existsSync(filePath)) {
    const stat = fs.statSync(filePath);
    return { sizeBytes: stat.size, url };
  }

  const pdfDoc = await PDFDocument.create();
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  for (let i = 0; i < pages.length; i++) {
    const pageData = pages[i];
    const page = pdfDoc.addPage([595, 842]); // A4
    const { width, height } = page.getSize();

    // Header band
    page.drawRectangle({
      x: 0,
      y: height - 92,
      width,
      height: 92,
      color: rgb(0.09, 0.24, 0.56),
    });

    page.drawText(title, {
      x: 42,
      y: height - 44,
      size: 19,
      font: fontBold,
      color: rgb(1, 1, 1),
    });

    page.drawText(subtitle, {
      x: 42,
      y: height - 68,
      size: 11,
      font: fontRegular,
      color: rgb(0.84, 0.9, 1),
    });

    // Section heading
    page.drawText(pageData.heading, {
      x: 42,
      y: height - 134,
      size: 15,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });

    page.drawLine({
      start: { x: 42, y: height - 144 },
      end: { x: width - 42, y: height - 144 },
      thickness: 1,
      color: rgb(0.82, 0.86, 0.92),
    });

    let y = height - 178;
    for (const line of pageData.lines) {
      const isCode = line.startsWith('> ');
      const isSubheading = line.startsWith('# ');
      const displayText = isCode ? line.slice(2) : isSubheading ? line.slice(2) : line;

      if (isCode) {
        page.drawRectangle({
          x: 42,
          y: y - 7,
          width: width - 84,
          height: 24,
          color: rgb(0.95, 0.96, 0.98),
          borderColor: rgb(0.84, 0.88, 0.93),
          borderWidth: 0.7,
        });
        page.drawText(displayText, {
          x: 52,
          y,
          size: 10.5,
          font: fontMono,
          color: rgb(0.11, 0.25, 0.55),
        });
        y -= 30;
      } else if (isSubheading) {
        y -= 6;
        page.drawText(displayText, {
          x: 42,
          y,
          size: 12.5,
          font: fontBold,
          color: rgb(0.15, 0.32, 0.68),
        });
        y -= 24;
      } else if (displayText === '') {
        y -= 10;
      } else {
        page.drawText(displayText, {
          x: 42,
          y,
          size: 11,
          font: fontRegular,
          color: rgb(0.2, 0.25, 0.33),
        });
        y -= 22;
      }
    }

    // Footer
    page.drawLine({
      start: { x: 42, y: 52 },
      end: { x: width - 42, y: 52 },
      thickness: 0.6,
      color: rgb(0.85, 0.88, 0.92),
    });
    page.drawText('Smart Exam Platform — Reference Study Sheet', {
      x: 42,
      y: 34,
      size: 9,
      font: fontRegular,
      color: rgb(0.45, 0.5, 0.58),
    });
    page.drawText(`Page ${i + 1} of ${pages.length}`, {
      x: width - 102,
      y: 34,
      size: 9,
      font: fontBold,
      color: rgb(0.3, 0.38, 0.48),
    });
  }

  const pdfBytes = await pdfDoc.save();
  fs.writeFileSync(filePath, pdfBytes);
  return { sizeBytes: pdfBytes.byteLength, url };
}

export async function seedDatabaseIfEmpty(): Promise<void> {
  const existingExams = db.prepare('SELECT COUNT(*) as c FROM exams').get() as { c: number };
  if (existingExams.c > 0) return;

  // Generate real multi-page PDF review files
  const algoPdf = await generateReviewPdf(
    'algorithms-review-sheet.pdf',
    'Algorithms & Data Structures',
    'Quick Reference Guide — Complexity, Trees & Problem Solving',
    [
      {
        heading: '1. Time Complexity (Big-O Cheat Sheet)',
        lines: [
          '# Common Growth Rates (Best to Worst)',
          '> O(1)        Constant   - Array index access, Hash lookup',
          '> O(log n)    Logarithmic - Binary Search, Balanced BST lookup',
          '> O(n)        Linear     - Single loop traversal',
          '> O(n log n)  Linearithmic - Merge Sort, Heap Sort, Quick Sort avg',
          '> O(n^2)      Quadratic  - Nested loops, Bubble/Insertion Sort',
          '',
          '# Binary Search Precondition',
          'Binary search divides the search space in half each iteration.',
          'The input array MUST be sorted prior to invoking Binary Search.',
          '',
          '# Binary Search Tree (BST) Properties',
          '- Left subtree contains only nodes with keys LESS than node key.',
          '- Right subtree contains only nodes with keys GREATER than node key.',
          '- In-order traversal produces sorted ascending output.',
          '- Balanced BST height h = floor(log2(n)) for n nodes.',
        ],
      },
      {
        heading: '2. Core Data Structures & Patterns',
        lines: [
          '# Linear Structures',
          '- Stack: LIFO (Last In, First Out). Operations: push, pop, peek.',
          '- Queue: FIFO (First In, First Out). Operations: enqueue, dequeue.',
          '- Hash Table: Average O(1) insert/lookup via hashing function.',
          '',
          '# Sorting Workflow Summary',
          '1. Divide the unsorted array into two halves.',
          '2. Recursively sort the left half and right half.',
          '3. Merge the two sorted halves in linear O(n) time.',
          '4. Return the unified sorted result.',
          '',
          '# JavaScript Array Reduction Example',
          '> const total = [2, 4, 6].reduce((acc, n) => acc + n, 0); // 12',
          '',
          'Space complexity of Merge Sort is O(n) due to auxiliary arrays.',
        ],
      },
    ]
  );

  const physicsPdf = await generateReviewPdf(
    'physics-optics-review.pdf',
    'Physics: Optics & Waves',
    'Formula Sheet — Reflection, Refraction & Wave Mechanics',
    [
      {
        heading: '1. Fundamental Wave Equations',
        lines: [
          '# Wave Speed Relationship',
          '> v = f * lambda   (m/s = Hz * m)',
          '',
          '# Period & Frequency',
          '> T = 1 / f        (s = 1 / Hz)',
          '',
          '# Speed of Light in Vacuum',
          '> c = 3.00 x 10^8 m/s',
          '',
          '# Refractive Index',
          '> n = c / v',
          'Light slows down and bends toward the normal when entering',
          'a medium with a higher refractive index (e.g., air to glass).',
        ],
      },
      {
        heading: '2. Snell Law & Prism Dispersion',
        lines: [
          '# Snell Law of Refraction',
          '> n1 * sin(theta1) = n2 * sin(theta2)',
          '',
          '# Dispersion Through a Prism',
          'Different wavelengths travel at slightly different speeds in glass.',
          'Violet light has a shorter wavelength and bends MORE than red light.',
          'Order from least refracted to most refracted:',
          'Red -> Orange -> Yellow -> Green -> Blue -> Indigo -> Violet.',
        ],
      },
    ]
  );

  const insertFile = db.prepare(
    `INSERT INTO exam_files (original_name, stored_name, file_type, mime_type, size_bytes, url)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  const algoFileId = Number(
    insertFile.run(
      'ملخص-الخوارزميات-وهياكل-البيانات.pdf',
      'algorithms-review-sheet.pdf',
      'pdf',
      'application/pdf',
      algoPdf.sizeBytes,
      algoPdf.url
    ).lastInsertRowid
  );

  const physicsFileId = Number(
    insertFile.run(
      'ملخص-قوانين-البصريات-والموجات.pdf',
      'physics-optics-review.pdf',
      'pdf',
      'application/pdf',
      physicsPdf.sizeBytes,
      physicsPdf.url
    ).lastInsertRowid
  );

  const insertExam = db.prepare(
    `INSERT INTO exams (
      slug, title, description, instructions, cover_image,
      review_pdf_file_id, review_pdf_url, duration_minutes,
      pass_percentage, pass_mode, is_active, allow_multiple_attempts,
      max_attempts, shuffle_questions, shuffle_options, show_explanations,
      instant_feedback, neutral_mode, show_leaderboard, leaderboard_mode, results_visible
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  // EXAM 1: Showcases ALL 10 question types!
  const exam1Id = Number(
    insertExam.run(
      'algorithms-fundamentals',
      'أساسيات الخوارزميات وهياكل البيانات',
      'اختبار شامل يغطي تعقيد الزمن (Big-O)، الأشجار الثنائية، الهياكل الخطية، وتحليل الأكواد مع ملف مراجعة PDF مرفق أثناء الحل.',
      'اقرأ كل سؤال بعناية. يتضمن الاختبار جميع أنواع الأسئلة (اختيار متعدد، ترتيب، إكمال فراغات، سؤال صورة، سؤال برمجي، ومقالي). يمكنك فتح ملف المراجعة في أي وقت من الزر العائم أسفل الشاشة.',
      '/src/assets/images/exam_cover_algorithms_1797880034661.jpg',
      algoFileId,
      algoPdf.url,
      25,
      50,
      'auto',
      1,
      1,
      0,
      0,
      0,
      1,
      1, // Instant feedback enabled!
      0,
      1,
      'best_attempt',
      1
    ).lastInsertRowid
  );

  // EXAM 2: Physics Optics & Waves
  const exam2Id = Number(
    insertExam.run(
      'optics-and-waves',
      'الفيزياء الحديثة: البصريات والموجات',
      'تقييم عملي لمفاهيم الانكسار، قانون سنيل، سرعة الموجة، وتشتت الضوء عبر المنشور الزجاجي.',
      'جميع القوانين الأساسية متوفرة في ورقة المراجعة المرفقة. يُنصح بالتحقق من الوحدات قبل تسليم الإجابة النهائية.',
      '/src/assets/images/exam_cover_physics_1797880036570.jpg',
      physicsFileId,
      physicsPdf.url,
      20,
      60,
      'manual',
      1,
      1,
      3,
      1,
      1,
      1,
      0,
      1, // Neutral mode example
      1,
      'best_attempt',
      1
    ).lastInsertRowid
  );

  // EXAM 3: Arabic Rhetoric & Literature
  const exam3Id = Number(
    insertExam.run(
      'arabic-rhetoric-essentials',
      'مهارات اللغة العربية والبلاغة',
      'اختبار سريع لقياس الإلمام بعلم البيان والبديع، الإعراب الأساسي، وجماليات الأسلوب العربي الفصيح.',
      'أجب بدقة مع مراعاة كتابة الهمزات بالشكل الصحيح قدر الإمكان (النظام يدعم المطابقة المرنة للغة العربية).',
      '/src/assets/images/exam_cover_arabic_lit_1797880035866.jpg',
      null,
      null,
      15,
      50,
      'auto',
      1,
      1,
      0,
      0,
      0,
      1,
      1,
      0,
      1,
      'all_attempts',
      1
    ).lastInsertRowid
  );

  const insertQ = db.prepare(
    `INSERT INTO questions (
      exam_id, order_index, question_type, prompt, points, explanation,
      image_url, code_snippet, code_language,
      accepted_answers_json, keywords_json, blanks_json,
      ordering_items_json, correct_order_json, config_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const insertOpt = db.prepare(
    `INSERT INTO exam_options (question_id, order_index, option_text, is_correct)
     VALUES (?, ?, ?, ?)`
  );

  // --- EXAM 1 QUESTIONS (ALL 10 TYPES) ---
  const e1q1 = Number(
    insertQ.run(
      exam1Id, 0, 'mcq',
      'ما هو التعقيد الزمني (Time Complexity) لخوارزمية البحث الثنائي (Binary Search) في أسوأ حالة؟',
      10,
      'لأن البحث الثنائي يقسّم نطاق البحث إلى النصف في كل خطوة، فإن تعقيده الزمني هو O(log n).',
      null, null, null, null, null, null, null, null, null
    ).lastInsertRowid
  );
  insertOpt.run(e1q1, 0, 'O(n)', 0);
  insertOpt.run(e1q1, 1, 'O(log n)', 1);
  insertOpt.run(e1q1, 2, 'O(n log n)', 0);
  insertOpt.run(e1q1, 3, 'O(1)', 0);

  const e1q2 = Number(
    insertQ.run(
      exam1Id, 1, 'true_false',
      'بنية المكدس (Stack) تعتمد على مبدأ الداخل أولًا يخرج أولًا (FIFO).',
      10,
      'خطأ؛ المكدس يعتمد على مبدأ LIFO (الداخل أخيرًا يخرج أولًا)، بينما الطابور (Queue) هو الذي يعتمد على FIFO.',
      null, null, null, null, null, null, null, null, null
    ).lastInsertRowid
  );
  insertOpt.run(e1q2, 0, 'صح', 0);
  insertOpt.run(e1q2, 1, 'خطأ', 1);

  const e1q3 = Number(
    insertQ.run(
      exam1Id, 2, 'multiple_select',
      'اختر جميع خوارزميات الترتيب التي تحقق تعقيدًا زمنيًا O(n log n) في المتوسط:',
      15,
      'كل من Merge Sort وHeap Sort وQuick Sort تحقق متوسط O(n log n)، بينما Bubble Sort هي O(n^2).',
      null, null, null, null, null, null, null, null,
      JSON.stringify({ partial_credit: true })
    ).lastInsertRowid
  );
  insertOpt.run(e1q3, 0, 'Merge Sort', 1);
  insertOpt.run(e1q3, 1, 'Bubble Sort', 0);
  insertOpt.run(e1q3, 2, 'Quick Sort', 1);
  insertOpt.run(e1q3, 3, 'Heap Sort', 1);

  insertQ.run(
    exam1Id, 3, 'fill_blank',
    'تعتمد بنية {{1}} على مبدأ LIFO بينما تعتمد بنية {{2}} على مبدأ FIFO.',
    10,
    'الفراغ الأول هو المكدس (Stack) والثاني هو الطابور (Queue).',
    null, null, null, null, null,
    JSON.stringify([
      { label: 'الفراغ الأول (LIFO)', accepted: ['stack', 'المكدس', 'مكدس'] },
      { label: 'الفراغ الثاني (FIFO)', accepted: ['queue', 'الطابور', 'طابور'] },
    ]),
    null, null, null
  );

  insertQ.run(
    exam1Id, 4, 'ordering',
    'رتّب خطوات خوارزمية Merge Sort من البداية إلى النهاية:',
    10,
    'تبدأ Merge Sort بتقسيم المصفوفة لنصفين ثم الترتيب العودي ثم الدمج ثم إرجاع النتيجة.',
    null, null, null, null, null, null,
    JSON.stringify([
      'إرجاع المصفوفة المرتبة النهائية',
      'تقسيم المصفوفة إلى نصفين متساويين',
      'دمج النصفين المرتبين في مصفوفة واحدة',
      'ترتيب كل نصف بشكل عودي (Recursively)',
    ]),
    JSON.stringify([
      'تقسيم المصفوفة إلى نصفين متساويين',
      'ترتيب كل نصف بشكل عودي (Recursively)',
      'دمج النصفين المرتبين في مصفوفة واحدة',
      'إرجاع المصفوفة المرتبة النهائية',
    ]),
    JSON.stringify({ partial_credit: true })
  );

  const e1q6 = Number(
    insertQ.run(
      exam1Id, 5, 'image_question',
      'تأمل مخطط الشجرة الثنائية الموضّح في الصورة. ما هي خاصية البحث التي تجعل زمن الوصول O(log n) في الشجرة المتوازنة؟',
      10,
      'التوازن يحافظ على ارتفاع الشجرة مساويًا تقريبًا لـ log2(n)، ما يمنع تحوّلها إلى قائمة مترابطة.',
      '/src/assets/images/question_binary_tree_1797880035797.jpg',
      null, null, null, null, null, null, null,
      JSON.stringify({ input_mode: 'mcq' })
    ).lastInsertRowid
  );
  insertOpt.run(e1q6, 0, 'الحفاظ على ارتفاع الشجرة متناسبًا مع log2(n)', 1);
  insertOpt.run(e1q6, 1, 'تخزين جميع القيم داخل العقدة الجذرية فقط', 0);
  insertOpt.run(e1q6, 2, 'ربط كل عقدة بجميع العقد الأخرى مباشرة', 0);

  const e1q7 = Number(
    insertQ.run(
      exam1Id, 6, 'code_question',
      'ما هو ناتج تنفيذ مقطع الكود التالي بلغة JavaScript؟',
      10,
      'تقوم الدالة reduce بجمع العناصر ابتداءً من القيمة الأولية 0: (0+2+4+6 = 12).',
      null,
      'const nums = [2, 4, 6];\nconst total = nums.reduce((acc, n) => acc + n, 0);\nconsole.log(total);',
      'javascript',
      null, null, null, null, null,
      JSON.stringify({ input_mode: 'mcq' })
    ).lastInsertRowid
  );
  insertOpt.run(e1q7, 0, '6', 0);
  insertOpt.run(e1q7, 1, '12', 1);
  insertOpt.run(e1q7, 2, '24', 0);
  insertOpt.run(e1q7, 3, 'undefined', 0);

  insertQ.run(
    exam1Id, 7, 'short_answer',
    'ما اسم الشرط الأساسي المطلوب في بيانات المصفوفة قبل تطبيق خوارزمية البحث الثنائي (Binary Search)؟ (كلمة واحدة أو كلمتان)',
    5,
    'يجب أن تكون المصفوفة مرتبة (Sorted) حتى يعمل البحث الثنائي بشكل صحيح.',
    null, null, null,
    JSON.stringify(['مرتبة', 'الترتيب', 'مصفوفة مرتبة', 'sorted', 'ordered']),
    null, null, null, null, null
  );

  insertQ.run(
    exam1Id, 8, 'long_text',
    'اشرح بإيجاز الفرق بين جدول التجزئة (Hash Table) والمصفوفة المرتبة من حيث سرعة البحث واستخدام الذاكرة.',
    10,
    'الإجابة النموذجية تشير إلى سرعة البحث O(1) في جدول التجزئة، مقابل O(log n) في المصفوفة المرتبة، وتكلفة الذاكرة الإضافية وتصادم القيم (Collisions).',
    null, null, null, null,
    JSON.stringify(['O(1)', 'O(log n)', 'ذاكرة', 'تصادم']),
    null, null, null, null
  );

  insertQ.run(
    exam1Id, 9, 'custom',
    'سؤال تطبيقي مخصص: اذكر مثالًا عمليًا واحدًا في تطبيقات الويب الحديثة يستخدم بنية الطابور (Queue) مع توضيح سبب اختيارها.',
    10,
    'يُستخدم الطابور في معالجة المهام الخلفية (Jobs) مثل إرسال البريد الإلكتروني أو طباعة الملفات لضمان الترتيب FIFO.',
    null, null, null, null,
    JSON.stringify(['FIFO', 'مهام', 'معالجة']),
    null, null, null,
    JSON.stringify({ input_mode: 'text', label: 'تقييم تطبيقي' })
  );

  // --- EXAM 2 QUESTIONS ---
  const e2q1 = Number(
    insertQ.run(
      exam2Id, 0, 'mcq',
      'عند انتقال الضوء من الهواء إلى الزجاج، ماذا يحدث لسرعته وطوله الموجي؟',
      25,
      'تقل سرعة الضوء ويقصر طوله الموجي بينما يبقى التردد ثابتًا.',
      null, null, null, null, null, null, null, null, null
    ).lastInsertRowid
  );
  insertOpt.run(e2q1, 0, 'تزداد السرعة ويزداد الطول الموجي', 0);
  insertOpt.run(e2q1, 1, 'تقل السرعة ويقل الطول الموجي ويبقى التردد ثابتًا', 1);
  insertOpt.run(e2q1, 2, 'تقل السرعة ويقل التردد', 0);

  const e2q2 = Number(
    insertQ.run(
      exam2Id, 1, 'true_false',
      'الضوء البنفسجي ينحرف بدرجة أكبر من الضوء الأحمر عند مروره خلال منشور زجاجي.',
      25,
      'صحيح؛ لأن للضوء البنفسجي طولًا موجيًا أقصر ومعامل انكسار أكبر في الزجاج.',
      null, null, null, null, null, null, null, null, null
    ).lastInsertRowid
  );
  insertOpt.run(e2q2, 0, 'صح', 1);
  insertOpt.run(e2q2, 1, 'خطأ', 0);

  insertQ.run(
    exam2Id, 2, 'fill_blank',
    'تُعطى سرعة الموجة بالعلاقة v = f × {{1}} وتقاس بوحدة {{2}}.',
    25,
    'سرعة الموجة تساوي التردد مضروبًا في الطول الموجي (lambda) وتقاس بـ m/s.',
    null, null, null, null, null,
    JSON.stringify([
      { label: 'الرمز الرياضي للطول الموجي', accepted: ['lambda', 'λ', 'الطول الموجي'] },
      { label: 'وحدة القياس', accepted: ['m/s', 'متر/ثانية', 'م/ث'] },
    ]),
    null, null, null
  );

  insertQ.run(
    exam2Id, 3, 'short_answer',
    'احسب سرعة موجة ترددها 50 Hz وطولها الموجي 4 m (اكتب الرقم فقط).',
    25,
    'v = f × λ = 50 × 4 = 200 m/s.',
    null, null, null,
    JSON.stringify(['200', '200 m/s', '٢٠٠']),
    null, null, null, null, null
  );

  // --- EXAM 3 QUESTIONS ---
  const e3q1 = Number(
    insertQ.run(
      exam3Id, 0, 'mcq',
      'ما نوع الصورة البيانية في قولنا: "العلمُ نورٌ"؟',
      25,
      'شُبّه العلم بالنور مع وجود المشبه والمشبه به، فهو تشبيه بليغ.',
      null, null, null, null, null, null, null, null, null
    ).lastInsertRowid
  );
  insertOpt.run(e3q1, 0, 'تشبيه بليغ', 1);
  insertOpt.run(e3q1, 1, 'استعارة مكنية', 0);
  insertOpt.run(e3q1, 2, 'كناية', 0);

  const e3q2 = Number(
    insertQ.run(
      exam3Id, 1, 'mcq',
      'في جملة "يكتبُ الطالبُ الدرسَ"، ما إعراب كلمة "الدرسَ"؟',
      25,
      'وقع عليها فعل الفاعل فهي مفعول به منصوب وعلامة نصبه الفتحة الظاهرة.',
      null, null, null, null, null, null, null, null, null
    ).lastInsertRowid
  );
  insertOpt.run(e3q2, 0, 'فاعل مرفوع', 0);
  insertOpt.run(e3q2, 1, 'مفعول به منصوب', 1);
  insertOpt.run(e3q2, 2, 'خبر مرفوع', 0);

  const e3q3 = Number(
    insertQ.run(
      exam3Id, 2, 'true_false',
      'الطباق هو الجمع بين كلمتين متضادتين في المعنى مثل: الليل والنهار.',
      25,
      'صحيح؛ الطباق من المحسنات المعنوية في علم البديع.',
      null, null, null, null, null, null, null, null, null
    ).lastInsertRowid
  );
  insertOpt.run(e3q3, 0, 'صح', 1);
  insertOpt.run(e3q3, 1, 'خطأ', 0);

  insertQ.run(
    exam3Id, 3, 'short_answer',
    'ما جمع كلمة "قلم"؟',
    25,
    'جمع تكسير لكلمة قلم هو: أقلام.',
    null, null, null,
    JSON.stringify(['أقلام', 'اقلام']),
    null, null, null, null, null
  );

  // Notification links per exam
  const insertNotif = db.prepare(
    `INSERT INTO notification_links (exam_id, title, description, link_url, link_label, tone, is_active)
     VALUES (?, ?, ?, ?, ?, ?, 1)`
  );
  insertNotif.run(
    exam1Id,
    'ملف المراجعة الشامل متاح للتحميل',
    'راجع جدول تعقيد الزمن (Big-O) وأهم خصائص الأشجار الثنائية قبل إعادة المحاولة.',
    algoPdf.url,
    'عرض ملف PDF',
    'info'
  );
  insertNotif.run(
    exam1Id,
    'تحدّ نفسك في اختبار البصريات والموجات',
    'بعد إكمال هذا الاختبار يمكنك الانتقال مباشرة إلى تقييم الفيزياء الحديثة.',
    '#/exam/optics-and-waves',
    'الانتقال للاختبار',
    'success'
  );
  insertNotif.run(
    exam2Id,
    'ورقة قوانين البصريات',
    'جميع قوانين سنيل والانكسار وسرعة الضوء في مكان واحد.',
    physicsPdf.url,
    'فتح الورقة',
    'info'
  );

  // Seed realistic students & completed attempts (computed via real grading engine!)
  const insertStudent = db.prepare(
    'INSERT INTO students (student_uid, full_name, avatar_url) VALUES (?, ?, ?)'
  );
  const insertNameHistory = db.prepare(
    'INSERT INTO student_name_history (student_id, old_name, new_name, changed_at) VALUES (?, ?, ?, ?)'
  );
  const insertActivity = db.prepare(
    'INSERT INTO student_activity_log (student_id, exam_id, action, details, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  const insertAttempt = db.prepare(
    `INSERT INTO attempts (exam_id, student_id, attempt_number, status, started_at, submitted_at, duration_seconds)
     VALUES (?, ?, ?, 'submitted', datetime('now', ?), datetime('now', ?), ?)`
  );
  const insertAnswer = db.prepare(
    `INSERT INTO answers (attempt_id, question_id, answer_json, is_correct, awarded_points, max_points)
     VALUES (?, ?, ?, ?, ?, ?)`
  );

  const loadQuestionsWithOptions = (examId: number) => {
    const qs = db
      .prepare('SELECT * FROM questions WHERE exam_id = ? ORDER BY order_index ASC')
      .all(examId) as DbQuestionRow[];
    return qs.map((q) => ({
      question: q,
      options: db
        .prepare('SELECT * FROM exam_options WHERE question_id = ? ORDER BY order_index ASC')
        .all(q.id) as DbOptionRow[],
    }));
  };

  const e1Data = loadQuestionsWithOptions(exam1Id);
  const e2Data = loadQuestionsWithOptions(exam2Id);
  const e3Data = loadQuestionsWithOptions(exam3Id);

  const seedAttempt = (
    studentId: number,
    examId: number,
    qData: Array<{ question: DbQuestionRow; options: DbOptionRow[] }>,
    attemptNum: number,
    minutesAgo: number,
    durationSeconds: number,
    buildAnswer: (q: DbQuestionRow, opts: DbOptionRow[], idx: number) => unknown
  ) => {
    const res = insertAttempt.run(
      examId,
      studentId,
      attemptNum,
      `-${minutesAgo + Math.ceil(durationSeconds / 60)} minutes`,
      `-${minutesAgo} minutes`,
      durationSeconds
    );
    const attemptId = Number(res.lastInsertRowid);
    for (let i = 0; i < qData.length; i++) {
      const { question, options } = qData[i];
      const rawAns = buildAnswer(question, options, i);
      const graded = gradeQuestion(question, options, rawAns);
      insertAnswer.run(
        attemptId,
        question.id,
        rawAns === null || rawAns === undefined ? null : JSON.stringify(rawAns),
        graded.is_correct,
        graded.awarded_points,
        graded.max_points
      );
    }
    recalculateAttemptTotals(attemptId);
    insertActivity.run(
      studentId,
      examId,
      'submit_attempt',
      `إتمام المحاولة رقم ${attemptNum} خلال ${durationSeconds} ثانية`,
      new Date(Date.now() - minutesAgo * 60000).toISOString()
    );
    return attemptId;
  };

  const studentsSpec = [
    { uid: 'STU-7K4M9P2X', name: 'سارة عبد الرحمن المنصور', prevName: 'سارة المنصور' },
    { uid: 'STU-3R8N5T6Q', name: 'يوسف خالد الدوسري', prevName: null },
    { uid: 'STU-9W2C4V7B', name: 'مريم حسن العتيبي', prevName: null },
    { uid: 'STU-5H6J3K8L', name: 'عمر طارق الشريف', prevName: 'عمر الشريف' },
    { uid: 'STU-2D7F4G9N', name: 'نور الهدى سليمان', prevName: null },
    { uid: 'STU-8P3Q6R2M', name: 'أحمد مصطفى الجندي', prevName: null },
    { uid: 'STU-4B9V7C5X', name: 'ليلى فهد القحطاني', prevName: null },
  ];

  const studentIds = studentsSpec.map((s) => {
    const id = Number(insertStudent.run(s.uid, s.name, null).lastInsertRowid);
    if (s.prevName) {
      insertNameHistory.run(id, s.prevName, s.name, new Date(Date.now() - 86400000 * 3).toISOString());
    }
    return id;
  });

  // Helper to get right/wrong answers cleanly
  const perfectAnswer = (q: DbQuestionRow, opts: DbOptionRow[]) => {
    if (q.question_type === 'mcq' || q.question_type === 'true_false' || q.question_type === 'image_question' || q.question_type === 'code_question') {
      return opts.find((o) => o.is_correct === 1)?.id ?? opts[0]?.id;
    }
    if (q.question_type === 'multiple_select') {
      return opts.filter((o) => o.is_correct === 1).map((o) => o.id);
    }
    if (q.question_type === 'ordering') {
      return JSON.parse(q.correct_order_json || '[]');
    }
    if (q.question_type === 'fill_blank') {
      const blanks = JSON.parse(q.blanks_json || '[]') as Array<{ accepted: string[] }>;
      return blanks.map((b) => b.accepted[0]);
    }
    if (q.question_type === 'short_answer') {
      const acc = JSON.parse(q.accepted_answers_json || '[]') as string[];
      return acc[0] || '';
    }
    if (q.question_type === 'long_text') {
      return 'يحقق جدول التجزئة سرعة بحث O(1) بينما المصفوفة المرتبة O(log n) لكنه يحتاج ذاكرة إضافية لمعالجة حالات تصادم القيم.';
    }
    return 'نستخدم Queue بنظام FIFO لتنفيذ مهام الخلفية ومعالجة الطلبات بالترتيب العادل.';
  };

  const wrongAnswer = (q: DbQuestionRow, opts: DbOptionRow[]) => {
    if (q.question_type === 'mcq' || q.question_type === 'true_false' || q.question_type === 'image_question' || q.question_type === 'code_question') {
      return opts.find((o) => o.is_correct === 0)?.id ?? null;
    }
    if (q.question_type === 'multiple_select') {
      return [opts.find((o) => o.is_correct === 0)?.id].filter(Boolean);
    }
    if (q.question_type === 'ordering') {
      return JSON.parse(q.ordering_items_json || '[]');
    }
    if (q.question_type === 'fill_blank') {
      return ['غير متأكد', ''];
    }
    return 'لا أعلم الإجابة';
  };

  // Exam 1 attempts (7 students, realistic ranking & tie-break)
  seedAttempt(studentIds[0], exam1Id, e1Data, 1, 240, 412, (q, o) => perfectAnswer(q, o));
  seedAttempt(studentIds[1], exam1Id, e1Data, 1, 190, 468, (q, o) => perfectAnswer(q, o)); // Tie broken by duration!
  seedAttempt(studentIds[2], exam1Id, e1Data, 1, 150, 515, (q, o, i) => (i === 7 ? wrongAnswer(q, o) : perfectAnswer(q, o)));
  seedAttempt(studentIds[3], exam1Id, e1Data, 1, 110, 620, (q, o, i) => (i === 1 || i === 4 ? wrongAnswer(q, o) : perfectAnswer(q, o)));
  seedAttempt(studentIds[3], exam1Id, e1Data, 2, 70, 540, (q, o, i) => (i === 4 ? wrongAnswer(q, o) : perfectAnswer(q, o)));
  seedAttempt(studentIds[4], exam1Id, e1Data, 1, 95, 702, (q, o, i) => (i === 2 || i === 6 ? wrongAnswer(q, o) : perfectAnswer(q, o)));
  seedAttempt(studentIds[5], exam1Id, e1Data, 1, 45, 795, (q, o, i) => (i >= 5 && i <= 7 ? wrongAnswer(q, o) : perfectAnswer(q, o)));
  seedAttempt(studentIds[6], exam1Id, e1Data, 1, 25, 860, (q, o, i) => (i % 2 === 1 ? null : perfectAnswer(q, o)));

  // Exam 2 attempts
  seedAttempt(studentIds[1], exam2Id, e2Data, 1, 180, 310, (q, o) => perfectAnswer(q, o));
  seedAttempt(studentIds[0], exam2Id, e2Data, 1, 140, 345, (q, o, i) => (i === 3 ? wrongAnswer(q, o) : perfectAnswer(q, o)));
  seedAttempt(studentIds[4], exam2Id, e2Data, 1, 60, 420, (q, o, i) => (i === 2 ? wrongAnswer(q, o) : perfectAnswer(q, o)));
  seedAttempt(studentIds[5], exam2Id, e2Data, 1, 30, 510, (q, o, i) => (i >= 2 ? wrongAnswer(q, o) : perfectAnswer(q, o)));

  // Exam 3 attempts
  seedAttempt(studentIds[2], exam3Id, e3Data, 1, 130, 210, (q, o) => perfectAnswer(q, o));
  seedAttempt(studentIds[0], exam3Id, e3Data, 1, 80, 238, (q, o) => perfectAnswer(q, o));
  seedAttempt(studentIds[6], exam3Id, e3Data, 1, 40, 290, (q, o, i) => (i === 1 ? wrongAnswer(q, o) : perfectAnswer(q, o)));

  // Platform feedback
  const insertFeedback = db.prepare(
    'INSERT INTO platform_feedback (student_id, exam_id, rating, message) VALUES (?, ?, ?, ?)'
  );
  insertFeedback.run(studentIds[0], exam1Id, 5, 'واجهة مريحة جدًا وسريعة على الهاتف، ميزة فتح ملف المراجعة PDF أثناء الحل ممتازة.');
  insertFeedback.run(studentIds[1], exam1Id, 5, 'التصحيح الفوري وشرح الإجابات ساعدني كثيرًا على فهم أخطائي في الخوارزميات.');
  insertFeedback.run(studentIds[2], exam3Id, 4, 'لوحة الشرف واضحة وأنيقة جدًا. أتمنى إضافة المزيد من امتحانات البلاغة.');
}

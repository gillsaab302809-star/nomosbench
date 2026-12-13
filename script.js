document.addEventListener('DOMContentLoaded', async () => {
  const toggle = document.querySelector('.menu-toggle');
  const nav = document.querySelector('.main-nav');
  if (toggle && nav) toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    nav.classList.toggle('open', open);
    toggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  });

  const config = window.NOMOS_CONFIG || {};
  const configured = Boolean(window.supabase?.createClient && config.supabaseUrl?.startsWith('https://') && config.supabasePublishableKey?.startsWith('sb_publishable_'));
  const db = configured ? window.supabase.createClient(config.supabaseUrl, config.supabasePublishableKey) : null;
  window.nomosDb = db;
  const setMessage = (node, message, isError = false) => {
    if (!node) return;
    node.textContent = message;
    node.classList.toggle('error-text', isError);
  };
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const niceDate = value => value ? new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '';
  const safeUrl = value => {
    try {
      if (typeof value !== 'string' || !value.trim()) return null;
      const url = new URL(value, location.href);
      return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
    } catch { return null; }
  };
  const richTags = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'A', 'PRE', 'CODE']);
  const richBlockedTags = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH']);
  function safeRichHtml(value) {
    const parsed = new DOMParser().parseFromString(String(value || ''), 'text/html');
    function clean(parent) {
      [...parent.childNodes].forEach(node => {
        if (node.nodeType !== Node.ELEMENT_NODE) return;
        if (richBlockedTags.has(node.tagName)) { node.remove(); return; }
        clean(node);
        if (!richTags.has(node.tagName)) { node.replaceWith(...node.childNodes); return; }
        const rawHref = node.tagName === 'A' ? node.getAttribute('href') : null;
        [...node.attributes].forEach(attribute => node.removeAttribute(attribute.name));
        if (node.tagName === 'A') {
          const href = safeUrl(rawHref || '');
          if (!href) { node.replaceWith(...node.childNodes); return; }
          node.setAttribute('href', href);
          node.setAttribute('target', '_blank');
          node.setAttribute('rel', 'noopener noreferrer');
        }
      });
    }
    clean(parsed.body);
    return parsed.body.innerHTML;
  }
  function richHtmlFromValue(value) {
    const text = String(value || '');
    if (/<\/?[a-z][^>]*>/i.test(text)) return safeRichHtml(text);
    if (!text.trim()) return '<p><br></p>';
    const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return escaped.split(/\n{2,}/).map(paragraph => '<p>' + paragraph.replace(/\n/g, '<br>') + '</p>').join('');
  }
  function setRichContent(node, value) { node.innerHTML = richHtmlFromValue(value); }
  function syncRichEditor(source) {
    const surface = source?.parentElement?.querySelector('.rich-editor-surface');
    if (surface) source.value = safeRichHtml(surface.innerHTML);
  }
  function refreshRichEditor(source) {
    const surface = source?.parentElement?.querySelector('.rich-editor-surface');
    if (surface) surface.innerHTML = richHtmlFromValue(source.value);
  }
  const fileNameForStorage = name => String(name || 'document').normalize('NFKD').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(-120) || 'document';
  async function storeMaterialFile(file, userId, status) {
    if (!file) return null;
    if (file.size > 10 * 1024 * 1024) throw new Error('Files must be 10 MB or smaller.');
    const bucket = status === 'published' ? 'nomos-public-files' : 'nomos-private-files';
    const path = userId + '/' + Date.now() + '-' + fileNameForStorage(file.name);
    const { error } = await db.storage.from(bucket).upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
    if (error) throw error;
    if (status !== 'published') return 'private://' + path;
    return db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
  }
  async function publishPrivateMaterial(value, userId) {
    if (!String(value || '').startsWith('private://')) return value;
    const privatePath = String(value).slice('private://'.length);
    const { data: file, error: downloadError } = await db.storage.from('nomos-private-files').download(privatePath);
    if (downloadError || !file) throw downloadError || new Error('The private draft file could not be found.');
    const publicPath = userId + '/' + Date.now() + '-' + fileNameForStorage(privatePath.split('/').pop());
    const { error: uploadError } = await db.storage.from('nomos-public-files').upload(publicPath, file, { contentType: file.type || 'application/octet-stream', upsert: false });
    if (uploadError) throw uploadError;
    return db.storage.from('nomos-public-files').getPublicUrl(publicPath).data.publicUrl;
  }
  async function uploadPrivateSubmissionFile(file, path) {
    if (!db) throw new Error('The database is not connected.');
    if (!file || file.size > 10 * 1024 * 1024) throw new Error('Choose a file smaller than 10 MB.');
    const safeName = fileNameForStorage(file.name);
    const objectPath = path + '/' + Date.now() + '-' + safeName;
    const { error } = await db.storage.from('nomos-private-files').upload(objectPath, file, { contentType: file.type || 'application/octet-stream', upsert: false });
    if (error) throw error;
    return objectPath;
  }
  async function publishSubmissionFile(privatePath, userId) {
    if (!privatePath) return null;
    const { data: file, error: downloadError } = await db.storage.from('nomos-private-files').download(privatePath);
    if (downloadError || !file) throw downloadError || new Error('The private research file could not be found.');
    const publicPath = userId + '/' + Date.now() + '-' + fileNameForStorage(privatePath.split('/').pop());
    const { error: uploadError } = await db.storage.from('nomos-public-files').upload(publicPath, file, { contentType: file.type || 'application/octet-stream', upsert: false });
    if (uploadError) throw uploadError;
    return db.storage.from('nomos-public-files').getPublicUrl(publicPath).data.publicUrl;
  }
  async function addPrivateFileLink(card, path, label) {
    if (!path || !db) return;
    const { data, error } = await db.storage.from('nomos-private-files').createSignedUrl(path, 300);
    if (error || !data?.signedUrl) return;
    const link = element('a', 'text-link', label || 'Open attached file ↗');
    link.href = data.signedUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; card.append(link);
  }
  document.querySelectorAll('textarea[data-rich-editor]').forEach(source => {
    const wrapper = document.createElement('div');
    wrapper.className = 'word-editor';
    const toolbar = document.createElement('div');
    toolbar.className = 'word-editor-toolbar';
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'Writing tools');
    const surface = document.createElement('div');
    surface.className = 'rich-editor-surface';
    surface.contentEditable = 'true';
    surface.setAttribute('role', 'textbox');
    surface.setAttribute('aria-multiline', 'true');
    surface.setAttribute('aria-label', source.closest('label')?.childNodes[0]?.textContent?.trim() || 'Formatted text');
    surface.style.minHeight = Math.max(170, Number(source.rows || 6) * 22) + 'px';
    const commands = [
      ['bold', 'B', 'Bold', null], ['italic', 'I', 'Italic', null], ['underline', 'U', 'Underline', null],
      ['formatBlock', 'H2', 'Heading 2', 'h2'], ['formatBlock', 'H3', 'Heading 3', 'h3'],
      ['insertUnorderedList', '• List', 'Bulleted list', null], ['insertOrderedList', '1. List', 'Numbered list', null],
      ['formatBlock', '“ ”', 'Quote', 'blockquote'], ['createLink', 'Link', 'Insert link', null],
      ['undo', 'Undo', 'Undo', null], ['redo', 'Redo', 'Redo', null]
    ];
    commands.forEach(([command, label, title, value]) => {
      const button = element('button', 'word-tool-button', label);
      button.type = 'button';
      button.title = title;
      button.setAttribute('aria-label', title);
      button.addEventListener('mousedown', event => event.preventDefault());
      button.addEventListener('click', () => {
        surface.focus();
        if (command === 'createLink') {
          const entered = window.prompt('Paste the link address (https://…)');
          const href = safeUrl(entered || '');
          if (href) document.execCommand(command, false, href);
        } else document.execCommand(command, false, value || undefined);
        syncRichEditor(source);
      });
      toolbar.append(button);
    });
    surface.innerHTML = richHtmlFromValue(source.value);
    surface.addEventListener('input', () => syncRichEditor(source));
    surface.addEventListener('paste', event => {
      event.preventDefault();
      const html = event.clipboardData?.getData('text/html');
      const plain = event.clipboardData?.getData('text/plain') || '';
      const pasted = html ? safeRichHtml(html) : richHtmlFromValue(plain);
      document.execCommand('insertHTML', false, pasted);
      syncRichEditor(source);
    });
    const required = source.required;
    source.required = false;
    source.hidden = true;
    source.setAttribute('aria-hidden', 'true');
    source.before(wrapper);
    wrapper.append(toolbar, surface, source);
    source.form?.addEventListener('submit', event => {
      syncRichEditor(source);
      if (required && !surface.innerText.replace(/\u00a0/g, ' ').trim()) {
        event.preventDefault();
        event.stopImmediatePropagation();
        surface.focus();
        setMessage(source.form.querySelector('.form-note'), 'Please add some text before saving.');
      }
    }, true);
    source.form?.addEventListener('reset', () => setTimeout(() => refreshRichEditor(source), 0));
  });
  function openContributorView(name) {
    document.querySelectorAll('[data-contributor-tab]').forEach(button => button.classList.toggle('selected', button.dataset.contributorTab === name));
    document.querySelectorAll('[data-contributor-panel]').forEach(panel => { panel.hidden = panel.dataset.contributorPanel !== name; });
  }
  document.querySelectorAll('[data-contributor-tab]').forEach(button => button.addEventListener('click', () => openContributorView(button.dataset.contributorTab)));
  const contentManagers = [
    { table: 'articles', formId: 'admin-article-form', listId: 'admin-articles-list', fields: ['category', 'title', 'summary', 'body', 'sources'], ownerField: 'author_id', label: 'article' },
    { table: 'news_posts', formId: 'news-form', listId: 'admin-news-list', fields: ['category', 'title', 'summary', 'body', 'source_name', 'source_url'], label: 'news story' },
    { table: 'materials', formId: 'material-form', listId: 'admin-materials-list', fields: ['category', 'title', 'description', 'url'], fileInputId: 'material-file', label: 'material' },
    { table: 'page_blocks', formId: 'page-block-form', listId: 'admin-page-blocks-list', fields: ['page_key', 'title', 'body', 'link_label', 'link_url'], label: 'page content' }
  ];
  let adminContentInitialized = false;

  const filters = [...document.querySelectorAll('.filter-button')];
  const empty = document.querySelector('.empty-state');
  function filterArticles(topic) {
    const cards = [...document.querySelectorAll('.article-card')];
    let shown = 0;
    cards.forEach(card => {
      const match = topic === 'all' || card.dataset.topic === topic;
      card.hidden = !match;
      if (match) shown++;
    });
    filters.forEach(button => button.classList.toggle('selected', button.dataset.filter === topic));
    if (empty) empty.hidden = shown !== 0;
  }
  filters.forEach(button => button.addEventListener('click', () => filterArticles(button.dataset.filter)));
  const requested = new URLSearchParams(location.search).get('topic');
  if (requested && filters.some(button => button.dataset.filter === requested)) filterArticles(requested);

  const applicationForm = document.querySelector('#application-form');
  if (applicationForm) {
    const formStatus = document.querySelector('#form-success');
    const formNote = applicationForm.querySelector('.form-note');
    const accountPanel = document.querySelector('#contributor-auth-panel');
    const accountMessage = document.querySelector('#contributor-auth-message');
    const applicationState = document.querySelector('#contributor-application-state');
    const signupForm = document.querySelector('#contributor-signup-form');
    const signinForm = document.querySelector('#contributor-signin-form');
    async function sendContributorSignIn(form, createAccount) {
      if (!db) return setMessage(accountMessage, 'The database is not connected yet.', true);
      const values = new FormData(form);
      const email = String(values.get('email') || '').trim();
      const redirectTo = location.href.split(/[?#]/)[0];
      const options = { emailRedirectTo: redirectTo, shouldCreateUser: createAccount };
      if (createAccount) options.data = { full_name: String(values.get('full_name') || '').trim() };
      const { error } = await db.auth.signInWithOtp({ email, options });
      setMessage(accountMessage, error ? error.message : 'Check your email and click the secure sign-in link to continue.');
    }
    signupForm?.addEventListener('submit', event => { event.preventDefault(); sendContributorSignIn(signupForm, true); });
    signinForm?.addEventListener('submit', event => { event.preventDefault(); sendContributorSignIn(signinForm, false); });
    async function showContributorApplication(user) {
      if (!user || !db) {
        if (accountPanel) accountPanel.hidden = false;
        applicationForm.hidden = true;
        if (applicationState) applicationState.hidden = true;
        return;
      }
      if (accountPanel) accountPanel.hidden = true;
      const { data: profile } = await db.from('profiles').select('role').eq('id', user.id).maybeSingle();
      const { data: priorApplication } = await db.from('applications').select('status').eq('applicant_id', user.id).maybeSingle();
      applicationForm.hidden = true;
      if (applicationState) { applicationState.hidden = false; applicationState.replaceChildren(); }
      if (profile?.role === 'contributor' || profile?.role === 'editor') {
        applicationState?.append(element('h3', '', 'Your contributor account is approved.'));
        const link = element('a', 'button button-dark', 'Open contributor desk →');
        link.href = 'portal.html'; applicationState?.append(link);
      } else if (priorApplication) {
        applicationState?.append(element('h3', '', 'Your application is awaiting review.'));
        applicationState?.append(element('p', '', 'We will contact you after the editorial team reviews your application. Contributor writing access opens after approval.'));
      } else {
        if (applicationState) applicationState.hidden = true;
        applicationForm.hidden = false;
        applicationForm.elements.name.value = user.user_metadata?.full_name || '';
        applicationForm.elements.email.value = user.email || '';
        applicationForm.elements.applicant_id.value = user.id;
      }
      document.querySelector('#contributor-signout')?.addEventListener('click', async () => { await db.auth.signOut(); location.reload(); }, { once: true });
    }
    if (!configured) setMessage(formNote, 'The site owner must connect the database before this form can accept applications.');
    applicationForm.hidden = true;
    if (db) {
      const { data: sessionData } = await db.auth.getSession();
      await showContributorApplication(sessionData.session?.user || null);
      db.auth.onAuthStateChange((_event, session) => showContributorApplication(session?.user || null));
    }
    applicationForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (!applicationForm.reportValidity()) return;
      if (!db) { if (formStatus) formStatus.hidden = false; return setMessage(formStatus, 'Applications are not connected yet. Please try again later.', true); }
      const { data: authData } = await db.auth.getSession();
      const applicant = authData.session?.user;
      if (!applicant) return setMessage(accountMessage, 'Create an account or sign in before applying.');
      const form = new FormData(applicationForm);
      let sampleFilePath = null;
      const sampleFile = applicationForm.querySelector('[name="sample_file"]')?.files?.[0];
      if (sampleFile) {
        try { sampleFilePath = await uploadPrivateSubmissionFile(sampleFile, 'applications'); }
        catch (uploadError) { return setMessage(formStatus, uploadError.message || 'The writing sample could not be uploaded. Check the storage setup.', true); }
      }
      const record = {
        full_name: String(form.get('name') || '').trim(),
        email: String(form.get('email') || '').trim(),
        applicant_id: applicant.id,
        location: String(form.get('location') || '').trim(),
        contribution_type: String(form.get('type') || ''),
        interest: String(form.get('interest') || '').trim(),
        pitch: String(form.get('pitch') || '').trim(),
        sample_url: String(form.get('sample') || '').trim() || null,
        sample_file_path: sampleFilePath,
        sample_file_name: sampleFile?.name || null,
        privacy_consent: form.get('privacy_consent') === 'on'
      };
      const { error } = await db.from('applications').insert(record);
      if (error) { if (formStatus) formStatus.hidden = false; return setMessage(formStatus, 'Could not send your application. Please try again later.', true); }
      applicationForm.reset();
      if (formStatus) formStatus.hidden = false;
      setMessage(formStatus, 'Thank you. Your application has been sent for editorial review. Applications appear in the private Admin Desk. The editorial team will contact you after reviewing it.');
      await showContributorApplication(applicant);
    });
  }

  const writerSubmissionForms = ['#writer-submission-form', '#research-submission-form'].map(selector => document.querySelector(selector)).filter(Boolean);
  writerSubmissionForms.forEach(writerSubmissionForm => {
    const status = writerSubmissionForm.querySelector('[data-submission-status]') || document.querySelector('#writer-submission-status, #research-submission-status');
    writerSubmissionForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (!writerSubmissionForm.reportValidity()) return;
      if (!db) return setMessage(status, 'The submission form is not connected yet. Please try again later.', true);
      const values = new FormData(writerSubmissionForm);
      const isResearchForm = writerSubmissionForm.id === 'research-submission-form';
      const attachment = writerSubmissionForm.querySelector('[name="attachment"]')?.files?.[0];
      const bodyText = String(values.get('body') || '').trim();
      if (!bodyText && !attachment) return setMessage(status, 'Write your research in the editor, attach a document, or do both.', true);
      if (!isResearchForm && !bodyText) return setMessage(status, 'Please write the article or attach a document before submitting.', true);
      let attachmentPath = null;
      if (attachment) {
        try { attachmentPath = await uploadPrivateSubmissionFile(attachment, 'applications/one-time'); }
        catch (uploadError) { return setMessage(status, uploadError.message || 'The attachment could not be uploaded. Try again.', true); }
      }
      const record = {
        full_name: String(values.get('full_name') || '').trim(),
        email: String(values.get('email') || '').trim(),
        content_type: isResearchForm ? 'research' : String(values.get('content_type') || 'article'),
        category: String(values.get('category') || 'Indian Law'),
        title: String(values.get('title') || '').trim(),
        summary: String(values.get('summary') || '').trim(),
        body: bodyText,
        sources: String(values.get('sources') || '').trim(),
        attachment_path: attachmentPath,
        attachment_name: attachment?.name || null,
        status: 'pending'
      };
      const { error } = await db.from('one_time_submissions').insert(record);
      if (error) return setMessage(status, 'Your work could not be sent. Please check the form and try again.', true);
      writerSubmissionForm.reset();
      setMessage(status, isResearchForm ? 'Your research has been sent to the editor. It will stay private until approved.' : 'Your work has been sent to the editor for review. It will not appear publicly until it is approved.');
    });
  });

  const cmsArticles = document.querySelector('#cms-articles');
  const cmsStatus = document.querySelector('#cms-articles-status');
  if (cmsArticles) {
    if (!db) {
      setMessage(cmsStatus, 'Reader submissions will appear here after the site owner connects the database.');
    } else {
      const { data, error } = await db.from('articles').select('id,title,summary,category,published_at,created_at,content_type,profiles(display_name)').eq('status', 'published').eq('content_type', 'article').order('published_at', { ascending: false });
      const { data: singleWriters } = await db.from('one_time_submissions').select('id,title,summary,category,published_at,content_type,full_name').eq('status', 'published').eq('content_type', 'article').order('published_at', { ascending: false });
      if (singleWriters?.length) data?.push(...singleWriters.map(item => ({ ...item, profiles: { display_name: item.full_name || 'Guest author' }, one_time: true })));
      if (error) setMessage(cmsStatus, 'Published contributor articles could not be loaded.');
      else if (!data.length) setMessage(cmsStatus, 'No contributor articles have been published yet.');
      else {
        cmsStatus?.remove();
        data.forEach(article => {
          const card = element('article', 'article-card');
          card.dataset.topic = article.category;
          const art = element('div', 'card-art art-1');
          art.append(element('span', '', article.category.toUpperCase()), element('b', '', '§'));
          card.append(art);
          const meta = element('div', 'article-meta');
          meta.append(element('span', '', article.category.toUpperCase()), element('span', '', 'CONTRIBUTOR ARTICLE'));
          card.append(meta);
          const title = element('h2');
          const link = element('a', '', article.title);
          link.href = 'article.html?id=' + encodeURIComponent(article.id) + (article.one_time ? '&source=single' : '');
          title.append(link);
          const articleSummary = element('p'); setRichContent(articleSummary, article.summary); card.append(title, articleSummary);
          const byline = element('div', 'byline');
          const name = article.profiles?.display_name || 'Nomos contributor';
          byline.append(element('span', 'avatar', name.split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()));
          const author = element('span', '', name);
          author.append(element('small', '', niceDate(article.published_at)));
          byline.append(author);
          card.append(byline);
          cmsArticles.append(card);
        });
        if (filters.length) filterArticles(filters.find(button => button.classList.contains('selected'))?.dataset.filter || 'all');
      }
    }
  }

  const newsTargets = { current: 'cms-news-current', legal: 'cms-news-legal', global: 'cms-news-global', other: 'cms-news-other' };
  if (Object.values(newsTargets).some(id => document.getElementById(id)) && db) {
    const adminNewsResult = await db.from('news_posts').select('*').eq('status', 'published').order('published_at', { ascending: false });
    const contributorNewsResult = await db.from('articles').select('id,title,summary,body,category,sources,published_at,content_type').eq('content_type', 'news').eq('status', 'published').order('published_at', { ascending: false });
    const { data: singleNews } = await db.from('one_time_submissions').select('id,title,summary,body,category,sources,published_at,content_type,full_name').eq('content_type', 'news').eq('status', 'published').order('published_at', { ascending: false });
    const data = [...(adminNewsResult.data || []), ...(contributorNewsResult.data || []).map(post => ({ ...post, source_name: 'Nomos contributor', source_url: null })), ...(singleNews || []).map(post => ({ ...post, source_name: post.full_name || 'Guest author', source_url: null, one_time: true }))];
    if (!adminNewsResult.error && !contributorNewsResult.error) {
      data.forEach(post => {
        const normalizedCategory = ({ 'Current News': 'current', 'Legal News': 'legal', 'Global News': 'global', 'Other News': 'other' })[post.category] || post.category;
        if (post.one_time && !newsTargets[normalizedCategory]) normalizedCategory = 'other';
        const target = document.getElementById(newsTargets[normalizedCategory]);
        if (!target) return;
        const card = element('article', 'news-live-card');
        card.append(element('div', 'article-meta', (post.content_type === 'news' ? String(post.category).toUpperCase() : post.category.toUpperCase() + ' NEWS') + ' · ' + niceDate(post.published_at)));
        const newsTitle = element('h3');
        if (post.content_type === 'news' || post.one_time) {
          const newsLink = element('a', '', post.title); newsLink.href = 'article.html?id=' + encodeURIComponent(post.id) + (post.one_time ? '&source=single' : ''); newsTitle.append(newsLink);
        } else newsTitle.textContent = post.title;
        card.append(newsTitle);
        if (post.summary) { const summary = element('p'); setRichContent(summary, post.summary); card.append(summary); }
        if (post.body) {
          const details = element('details', 'news-full-story');
          details.append(element('summary', '', 'Read the full update'));
          const story = element('div', 'rich-output');
          setRichContent(story, post.body);
          details.append(story);
          card.append(details);
        }
        const sourceUrl = safeUrl(post.source_url);
        if (sourceUrl) {
          const source = element('a', 'text-link news-source-link', post.source_name || 'Open primary source ↗');
          source.href = sourceUrl; source.target = '_blank'; source.rel = 'noopener noreferrer'; card.append(source);
        }
        target.append(card);
        const categorySection = target.closest('.news-category');
        categorySection?.querySelectorAll('[data-prototype-sample="true"]').forEach(sample => { sample.hidden = true; });
      });
    }
  }

  const materialsTarget = document.getElementById('cms-materials');
  if (materialsTarget && db) {
    const { data, error } = await db.from('materials').select('id,category,title,description,url,published_at').eq('status', 'published').order('published_at', { ascending: false });
    if (!error && data) data.forEach(item => {
      const card = element('article', 'material-card cms-material-card');
      card.append(element('span', 'material-index', item.category.toUpperCase()));
      card.append(element('div', 'material-icon material-blue', '§'));
      card.append(element('h3', '', item.title));
      card.append(element('p', '', item.description));
      const safeMaterialUrl = safeUrl(item.url);
      if (safeMaterialUrl) {
        const link = element('a', '', 'Open material ↗');
        link.href = safeMaterialUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; card.append(link);
      }
      materialsTarget.append(card);
    });
    const { data: research } = await db.from('articles').select('id,category,title,summary,published_at').eq('content_type', 'research').eq('status', 'published').order('published_at', { ascending: false });
    const { data: guestResearch } = await db.from('one_time_submissions').select('id,category,title,summary,published_at,full_name').eq('content_type', 'research').eq('status', 'published').order('published_at', { ascending: false });
    research?.forEach(item => {
      const card = element('article', 'material-card cms-material-card');
      card.append(element('span', 'material-index', 'CONTRIBUTOR RESEARCH'));
      card.append(element('div', 'material-icon material-blue', '§'));
      card.append(element('h3', '', item.title));
      const summary = element('p'); setRichContent(summary, item.summary); card.append(summary);
      const link = element('a', '', 'Read research ↗'); link.href = 'article.html?id=' + encodeURIComponent(item.id); card.append(link);
      materialsTarget.append(card);
    });
    guestResearch?.forEach(item => {
      const card = element('article', 'material-card cms-material-card');
      card.append(element('span', 'material-index', 'GUEST RESEARCH'));
      card.append(element('div', 'material-icon material-blue', '§'));
      card.append(element('h3', '', item.title));
      const summary = element('p'); setRichContent(summary, item.summary); card.append(summary);
      const link = element('a', '', 'Read research ↗'); link.href = 'article.html?id=' + encodeURIComponent(item.id) + '&source=single'; card.append(link);
      materialsTarget.append(card);
    });
  }

  const researchTarget = document.querySelector('#cms-research');
  const researchStatus = document.querySelector('#cms-research-status');
  if (researchTarget) {
    if (!db) setMessage(researchStatus, 'Published research will appear here after the site database is connected.');
    else {
      const { data: contributorResearch, error: contributorResearchError } = await db.from('articles').select('id,category,title,summary,published_at,profiles(display_name)').eq('content_type', 'research').eq('status', 'published').order('published_at', { ascending: false });
      const { data: writerResearch, error: writerResearchError } = await db.from('one_time_submissions').select('id,category,title,summary,body,published_at,full_name,published_file_url,published_file_name').eq('content_type', 'research').eq('status', 'published').order('published_at', { ascending: false });
      if (contributorResearchError && writerResearchError) setMessage(researchStatus, 'Published research could not be loaded.');
      const rows = [...(contributorResearch || []).map(item => ({ ...item, author: item.profiles?.display_name || 'Nomos contributor', source: 'contributor' })), ...(writerResearch || []).map(item => ({ ...item, author: item.full_name || 'Nomos writer', source: 'writer' }))];
      if (!rows.length && !contributorResearchError && !writerResearchError) setMessage(researchStatus, 'No research has been published yet.');
      rows.forEach(item => {
        const card = element('article', 'material-card cms-material-card research-card');
        card.append(element('span', 'material-index', item.category.toUpperCase() + ' · RESEARCH'));
        card.append(element('div', 'material-icon material-blue', '§'));
        card.append(element('h2', '', item.title));
        if (item.summary) { const summary = element('p'); setRichContent(summary, item.summary); card.append(summary); }
        card.append(element('p', 'article-meta', item.author + ' · ' + niceDate(item.published_at)));
        if (item.body || item.source === 'contributor') {
          const link = element('a', 'text-link', 'Read research →');
          link.href = 'article.html?id=' + encodeURIComponent(item.id) + (item.source === 'writer' ? '&source=single' : '');
          card.append(link);
        }
        if (item.published_file_url) {
          const fileLink = element('a', 'text-link', 'Open research document' + (item.published_file_name ? ': ' + item.published_file_name : '') + ' ↗');
          fileLink.href = safeUrl(item.published_file_url) || '#'; fileLink.target = '_blank'; fileLink.rel = 'noopener noreferrer'; card.append(fileLink);
        }
        researchTarget.append(card);
      });
    }
  }

  const siteSearchForm = document.querySelector('#site-search-form');
  const siteSearchResults = document.querySelector('#site-search-results');
  const siteSearchStatus = document.querySelector('#site-search-status');
  if (siteSearchForm && siteSearchResults) {
    const queryInput = siteSearchForm.elements.q;
    const query = (new URLSearchParams(location.search).get('q') || '').trim();
    if (queryInput) queryInput.value = query;
    if (!query) setMessage(siteSearchStatus, 'Search published articles, research, news, and legal materials.');
    else if (!db) setMessage(siteSearchStatus, 'Search is unavailable until the site database is connected.', true);
    else {
      const { data: articles } = await db.from('articles').select('id,title,summary,body,category,content_type,published_at').eq('status', 'published').limit(250);
      const { data: writers } = await db.from('one_time_submissions').select('id,title,summary,body,category,content_type,published_at,full_name,published_file_url,published_file_name,status').eq('status', 'published').limit(250);
      const { data: materials } = await db.from('materials').select('id,title,description,category,url,published_at').eq('status', 'published').limit(250);
      const { data: news } = await db.from('news_posts').select('id,title,summary,body,category,published_at,source_url').eq('status', 'published').limit(250);
      const term = query.toLocaleLowerCase();
      let results = [
        ...(articles || []).map(item => ({ ...item, kind: item.content_type === 'research' ? 'Research' : item.content_type === 'news' ? 'Legal news' : 'Article', href: 'article.html?id=' + encodeURIComponent(item.id) })),
        ...(writers || []).map(item => ({ ...item, kind: item.content_type === 'research' ? 'Research' : item.content_type === 'news' ? 'Legal news' : 'Article', author: item.full_name, href: 'article.html?id=' + encodeURIComponent(item.id) + '&source=single' })),
        ...(materials || []).map(item => ({ ...item, summary: item.description, kind: 'Legal material', href: safeUrl(item.url) || 'materials.html', external: Boolean(safeUrl(item.url)) })),
        ...(news || []).map(item => ({ ...item, kind: 'News', href: 'news.html' }))
      ].filter(item => [item.title, item.summary, item.body, item.description, item.category, item.kind, item.published_file_name].some(value => String(value || '').toLocaleLowerCase().includes(term)));
      const staticPages = await Promise.all(['materials.html', 'articles.html', 'news.html', 'index.html'].map(async page => {
        try {
          const response = await fetch(page);
          if (!response.ok) return [];
          const parsed = new DOMParser().parseFromString(await response.text(), 'text/html');
          return [...parsed.querySelectorAll('.material-card, .article-card, .mini-article, .feature-card, .news-live-card')].map(card => {
            const heading = card.querySelector('h2, h3, h4');
            const anchor = heading?.querySelector('a') || card.querySelector('a');
            const title = heading?.textContent?.trim();
            return title ? { title, summary: card.querySelector('p')?.textContent?.trim() || '', category: card.querySelector('.article-meta, .material-index')?.textContent?.trim() || '', kind: page === 'materials.html' ? 'Legal material' : page === 'news.html' ? 'News' : 'Article', href: anchor?.getAttribute('href') || page } : null;
          }).filter(Boolean);
        } catch { return []; }
      }));
      const staticMatches = staticPages.flat().filter(item => [item.title, item.summary, item.category].some(value => String(value || '').toLocaleLowerCase().includes(term)));
      const knownTitles = new Set(results.map(item => item.title.toLocaleLowerCase()));
      results.push(...staticMatches.filter(item => !knownTitles.has(item.title.toLocaleLowerCase())));
      siteSearchResults.replaceChildren();
      setMessage(siteSearchStatus, results.length ? results.length + ' result' + (results.length === 1 ? '' : 's') + ' for “' + query + '”.' : 'No published items matched “' + query + '”.');
      results.forEach(item => {
        const card = element('article', 'search-result-card');
        card.append(element('p', 'eyebrow', item.kind + ' · ' + (item.category || 'Nomos')));
        const heading = element('h2'); const link = element('a', '', item.title); link.href = item.href;
        if (item.external) { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
        heading.append(link); card.append(heading);
        if (item.summary) { const summary = element('p'); setRichContent(summary, item.summary); card.append(summary); }
        if (item.author) card.append(element('small', '', item.author));
        siteSearchResults.append(card);
      });
    }
    siteSearchForm.addEventListener('submit', event => {
      event.preventDefault();
      const next = new URL(location.href); next.searchParams.set('q', String(new FormData(siteSearchForm).get('q') || '').trim());
      location.href = next.href;
    });
  }

  const pageKeyMap = { 'index.html': 'home', 'articles.html': 'articles', 'news.html': 'news', 'materials.html': 'materials', 'research.html': 'research', 'contribute.html': 'contribute', 'about.html': 'about' };
  const currentPageKey = pageKeyMap[location.pathname.split('/').pop()] || 'home';
  const pageBlocks = document.querySelector('[data-cms-page="' + currentPageKey + '"]');
  if (pageBlocks && db) {
    const { data, error } = await db.from('page_blocks').select('title,body,link_label,link_url,published_at').eq('page_key', currentPageKey).eq('status', 'published').order('published_at', { ascending: false });
    if (!error && data?.length) {
      pageBlocks.hidden = false;
      data.forEach(block => {
        const card = element('article', 'cms-page-block');
        card.append(element('h2', '', block.title));
        if (block.body) { const body = element('div', 'rich-output'); setRichContent(body, block.body); card.append(body); }
        const blockUrl = safeUrl(block.link_url);
        if (blockUrl && block.link_label) {
          const link = element('a', 'text-link', block.link_label + ' ↗');
          link.href = blockUrl; link.target = '_blank'; link.rel = 'noopener noreferrer'; card.append(link);
        }
        pageBlocks.append(card);
      });
    }
  }

  const articleReader = document.querySelector('#published-article');
  if (articleReader) {
    const id = new URLSearchParams(location.search).get('id');
    const loading = document.querySelector('#article-loading');
    if (!db) setMessage(loading, 'The article reader will be available after the database is connected.');
    else if (!id) setMessage(loading, 'No article was selected. Browse the Articles page.');
    else {
      const source = new URLSearchParams(location.search).get('source');
      const { data, error } = source === 'single'
        ? await db.from('one_time_submissions').select('id,title,summary,body,category,sources,published_at,full_name,published_file_url,published_file_name').eq('id', id).eq('status', 'published').maybeSingle()
        : await db.from('articles').select('id,title,summary,body,category,sources,published_at,profiles(display_name)').eq('id', id).eq('status', 'published').maybeSingle();
      if (error || !data) setMessage(loading, 'This article could not be found.');
      else {
        loading?.remove();
        articleReader.append(element('p', 'eyebrow', data.category.toUpperCase()));
        articleReader.append(element('h1', '', data.title));
        articleReader.append(element('p', 'published-summary', data.summary));
        articleReader.append(element('p', 'published-byline', (data.profiles?.display_name || data.full_name || 'Nomos contributor') + ' · ' + niceDate(data.published_at)));
        const body = element('div', 'published-body rich-output');
        setRichContent(body, data.body);
        articleReader.append(body);
        if (data.sources) {
          const sources = element('section', 'published-sources');
          sources.append(element('h2', '', 'Sources and citations'));
          sources.append(element('div', 'published-body', data.sources));
          articleReader.append(sources);
        }
        const publishedFile = safeUrl(data.published_file_url);
        if (publishedFile) {
          const fileLink = element('a', 'button button-outline published-attachment', 'Open attached research' + (data.published_file_name ? ': ' + data.published_file_name : '') + ' ↗');
          fileLink.href = publishedFile; fileLink.target = '_blank'; fileLink.rel = 'noopener noreferrer'; articleReader.append(fileLink);
        }
      }
    }
  }

  const portalLogin = document.querySelector('#portal-login');
  const portalMessage = document.querySelector('#portal-message');
  const portalLoginMessage = document.querySelector('#portal-login-message');
  const portalWorkspace = document.querySelector('#portal-workspace');
  const portalConfigWarning = document.querySelector('#portal-config-warning');
  if (portalLogin) {
    if (!configured && portalConfigWarning) portalConfigWarning.hidden = false;
    portalLogin.addEventListener('submit', async event => {
      event.preventDefault();
      if (!db) return setMessage(portalLoginMessage, 'The database is not connected yet.', true);
      const email = new FormData(portalLogin).get('email');
      const redirectTo = location.href.split(/[?#]/)[0];
      const { error } = await db.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo, shouldCreateUser: false } });
      setMessage(portalLoginMessage, error ? 'Could not send the sign-in link. Check that you were invited and try again.' : 'Check your email for a secure sign-in link.');
    });
    document.querySelector('#portal-signout')?.addEventListener('click', async () => { await db?.auth.signOut(); location.reload(); });
    if (db) {
      const { data: sessionData } = await db.auth.getSession();
      if (sessionData.session?.user) await showPortal(sessionData.session.user);
      db.auth.onAuthStateChange((_event, session) => {
        if (session?.user) showPortal(session.user);
        else { portalLogin.hidden = false; portalWorkspace.hidden = true; }
      });
    }
  }

  async function showPortal(user) {
    if (!db || !portalWorkspace) return;
    const { data: profile, error } = await db.from('profiles').select('display_name,role').eq('id', user.id).maybeSingle();
    if (error || !profile) {
      setMessage(portalLoginMessage, 'This account is not enabled for the Nomos contributor portal.', true);
      return;
    }
    const editorDesk = document.querySelector('#editor-workspace');
    const contributorDesk = document.querySelector('#contributor-workspace');
    if (profile.role !== 'editor' && !contributorDesk) {
      setMessage(portalLoginMessage, 'This page is for the Nomos editor. Sign in with an editor account or return to the contributor portal.', true);
      return;
    }
    if (profile.role === 'applicant') {
      portalLogin.hidden = true;
      portalWorkspace.hidden = false;
      document.querySelector('#portal-role-label').textContent = 'APPLICATION PENDING';
      document.querySelector('#portal-welcome').textContent = 'Your application is being reviewed';
      const pendingPanel = document.querySelector('#pending-contributor-panel');
      if (pendingPanel) pendingPanel.hidden = false;
      if (contributorDesk) contributorDesk.hidden = true;
      if (editorDesk) editorDesk.hidden = true;
      return;
    }
    portalLogin.hidden = true;
    portalWorkspace.hidden = false;
    document.querySelector('#portal-welcome').textContent = 'Welcome, ' + profile.display_name;
    document.querySelector('#portal-role-label').textContent = profile.role === 'editor' ? 'ADMIN & CONTRIBUTOR WORKSPACE' : 'CONTRIBUTOR WORKSPACE';
    if (profile.role === 'editor') {
      if (editorDesk) editorDesk.hidden = false;
      if (contributorDesk) contributorDesk.hidden = false;
      await loadApplications();
      await loadReviewQueue();
      await loadOneTimeSubmissions();
      await loadAdminContent();
      await loadMyArticles(user);
    } else {
      if (contributorDesk) contributorDesk.hidden = false;
      if (editorDesk) editorDesk.hidden = true;
      await loadMyArticles(user);
    }
  }

  async function loadApplications() {
    const list = document.querySelector('#applications-list');
    if (!list) return;
    list.replaceChildren();
    const { data, error } = await db.from('applications').select('*').order('created_at', { ascending: false });
    if (error) return list.append(element('p', 'form-note error-text', 'Applications could not be loaded.'));
    if (!data.length) return list.append(element('p', 'form-note', 'No applications received yet.'));
    for (const application of data) {
      const card = element('article', 'review-card');
      card.append(element('div', 'article-meta', application.contribution_type + ' · ' + application.status.toUpperCase() + ' · ' + niceDate(application.created_at)));
      card.append(element('h4', '', application.full_name));
      card.append(element('p', 'review-contact', application.email + (application.location ? ' · ' + application.location : '')));
      card.append(element('p', '', 'Interest: ' + (application.interest || 'Not specified')));
      card.append(element('p', 'preline', application.pitch));
      const safeSample = safeUrl(application.sample_url);
      if (safeSample) {
        const sample = element('a', 'text-link', 'Open writing sample ↗');
        sample.href = safeSample; sample.target = '_blank'; sample.rel = 'noopener noreferrer'; card.append(sample);
      }
      await addPrivateFileLink(card, application.sample_file_path, application.sample_file_name ? 'Review file: ' + application.sample_file_name + ' ↗' : 'Review attached writing sample ↗');
      const actions = element('div', 'form-actions');
      const contact = element('a', 'button button-outline', 'Email applicant');
      contact.href = 'mailto:' + encodeURIComponent(application.email) + '?subject=' + encodeURIComponent('Nomos contributor application');
      actions.append(contact);
      [['selected', 'Select applicant'], ['not_selected', 'Not selected']].forEach(([status, label]) => {
        const button = element('button', 'button ' + (status === 'selected' ? 'button-dark' : 'button-outline'), label);
        button.type = 'button';
        button.addEventListener('click', async () => {
          const nextStatus = status === 'not_selected' ? 'not_selected' : 'selected';
          const approval = nextStatus === 'selected' && application.applicant_id
            ? await db.rpc('approve_nomos_application', { p_application_id: application.id })
            : await db.from('applications').update({ status: nextStatus }).eq('id', application.id);
          const updateError = approval.error;
          setMessage(portalMessage, updateError ? 'Application status could not be updated.' : nextStatus === 'selected' && application.applicant_id ? 'Applicant selected. Their account now has contributor access; ask them to sign in to the portal.' : nextStatus === 'selected' ? 'Applicant selected. This older application has no linked account; invite their email from Supabase Authentication → Users.' : 'Application marked not selected.', Boolean(updateError));
          if (!updateError) await loadApplications();
        });
        actions.append(button);
      });
      card.append(actions);
      list.append(card);
    }
  }

  async function loadReviewQueue() {
    const list = document.querySelector('#review-list');
    if (!list) return;
    list.replaceChildren();
    const { data, error } = await db.from('articles').select('id,title,summary,body,category,sources,content_type,attachment_path,attachment_name,created_at,profiles(display_name)').eq('status', 'submitted').order('created_at', { ascending: true });
    if (error) return list.append(element('p', 'form-note error-text', 'Review queue could not be loaded.'));
    if (!data.length) return list.append(element('p', 'form-note', 'No articles are waiting for review.'));
    for (const article of data) {
      const card = element('article', 'review-card');
      card.append(element('div', 'article-meta', String(article.content_type || 'article').toUpperCase() + ' · ' + article.category + ' · ' + niceDate(article.created_at)));
      card.append(element('h4', '', article.title));
      card.append(element('p', 'review-contact', 'By ' + (article.profiles?.display_name || 'Contributor')));
      card.append(element('p', '', article.summary));
      const reviewBody = element('div', 'review-body rich-output');
      setRichContent(reviewBody, article.body);
      card.append(reviewBody);
      if (article.sources) card.append(element('p', 'preline', 'Sources: ' + article.sources));
      await addPrivateFileLink(card, article.attachment_path, article.attachment_name ? 'Review attachment: ' + article.attachment_name + ' ↗' : 'Review attachment ↗');
      const feedback = element('textarea', 'editor-feedback');
      feedback.rows = 2; feedback.placeholder = 'Optional note for the contributor';
      card.append(feedback);
      const actions = element('div', 'form-actions');
      [['published', 'Publish'], ['changes_requested', 'Request changes'], ['rejected', 'Reject']].forEach(([status, label]) => {
        const button = element('button', 'button ' + (status === 'published' ? 'button-dark' : 'button-outline'), label);
        button.type = 'button';
        button.addEventListener('click', async () => {
          const update = { status, editor_feedback: feedback.value.trim() || null };
          if (status === 'published') update.published_at = new Date().toISOString();
          const { error: updateError } = await db.from('articles').update(update).eq('id', article.id);
          setMessage(portalMessage, updateError ? 'Submission status could not be updated.' : status === 'published' ? String(article.content_type || 'article') + ' published. It is now visible in the matching website section.' : 'Submission marked ' + status.replace('_', ' ') + '.', Boolean(updateError));
          if (!updateError) await loadReviewQueue();
        });
        actions.append(button);
      });
      card.append(actions);
      list.append(card);
    }
  }

  async function loadOneTimeSubmissions() {
    const list = document.querySelector('#single-submissions-list');
    if (!list) return;
    list.replaceChildren();
    const { data, error } = await db.from('one_time_submissions').select('*').eq('status', 'pending').order('created_at', { ascending: true });
    if (error) return list.append(element('p', 'form-note error-text', 'Writer submissions could not be loaded.'));
    if (!data.length) return list.append(element('p', 'form-note', 'No writer submissions are waiting for review.'));
    for (const submission of data) {
      const card = element('article', 'review-card');
      card.append(element('div', 'article-meta', 'WRITER SUBMISSION · ' + submission.content_type.toUpperCase() + ' · ' + submission.category + ' · ' + niceDate(submission.created_at)));
      card.append(element('h4', '', submission.title));
      card.append(element('p', 'review-contact', submission.full_name + ' · ' + submission.email));
      if (submission.summary) { const summary = element('div', 'review-body rich-output'); setRichContent(summary, submission.summary); card.append(summary); }
      if (submission.body) { const body = element('div', 'review-body rich-output'); setRichContent(body, submission.body); card.append(body); }
      if (submission.sources) card.append(element('p', 'preline', 'Sources: ' + submission.sources));
      await addPrivateFileLink(card, submission.attachment_path, submission.attachment_name ? 'Review attachment: ' + submission.attachment_name + ' ↗' : 'Review attachment ↗');
      const actions = element('div', 'form-actions');
      [['published', 'Publish'], ['rejected', 'Reject']].forEach(([status, label]) => {
        const button = element('button', 'button ' + (status === 'published' ? 'button-dark' : 'button-outline'), label);
        button.type = 'button';
        button.addEventListener('click', async () => {
          const update = { status, updated_at: new Date().toISOString(), published_at: status === 'published' ? new Date().toISOString() : null };
          if (status === 'published' && submission.attachment_path) {
            try {
              const { data: sessionData } = await db.auth.getSession();
              update.published_file_url = await publishSubmissionFile(submission.attachment_path, sessionData.session.user.id);
              update.published_file_name = submission.attachment_name;
            } catch (publishError) {
              return setMessage(portalMessage, publishError.message || 'Could not publish the attached file.', true);
            }
          }
          const { error: updateError } = await db.from('one_time_submissions').update(update).eq('id', submission.id);
          setMessage(portalMessage, updateError ? 'Could not update this submission.' : status === 'published' ? 'Published on the matching website page.' : 'Submission rejected.', Boolean(updateError));
          if (!updateError) await loadOneTimeSubmissions();
        });
        actions.append(button);
      });
      card.append(actions);
      list.append(card);
    }
  }

  async function loadAdminContent() {
    const bindHandlers = !adminContentInitialized;
    adminContentInitialized = true;
    for (const manager of contentManagers) {
      const form = document.getElementById(manager.formId);
      const list = document.getElementById(manager.listId);
      if (!form || !list) continue;
      if (bindHandlers) form.addEventListener('submit', async event => {
        event.preventDefault();
        const { data: sessionData } = await db.auth.getSession();
        const user = sessionData.session?.user;
        if (!user) return setMessage(portalMessage, 'Sign in again to publish content.', true);
        const values = new FormData(form);
        const id = String(values.get('content_id') || '');
        const status = event.submitter?.dataset.contentAction === 'publish' ? 'published' : 'draft';
        const record = { [manager.ownerField || 'created_by']: user.id, status, updated_at: new Date().toISOString(), published_at: status === 'published' ? new Date().toISOString() : null };
        manager.fields.forEach(field => {
          const value = String(values.get(field) || '').trim();
          record[field] = value || (['source_name', 'source_url', 'link_label', 'link_url'].includes(field) ? null : '');
        });
        if (manager.fileInputId) {
          const file = form.querySelector('#' + manager.fileInputId)?.files?.[0];
          if (status === 'published' && !file && !record.url) return setMessage(portalMessage, 'Add a web link or attach a document before publishing this material.', true);
          try {
            if (file) record.url = await storeMaterialFile(file, user.id, status);
            else if (status === 'published') record.url = await publishPrivateMaterial(record.url, user.id);
          } catch (uploadError) {
            return setMessage(portalMessage, uploadError.message || 'The document could not be uploaded. Check the Storage setup and try again.', true);
          }
        }
        const result = id
          ? await db.from(manager.table).update(record).eq('id', id)
          : await db.from(manager.table).insert(record);
        if (result.error) return setMessage(portalMessage, 'Could not save ' + manager.label + '. Check the form and database setup.', true);
        form.reset();
        setMessage(portalMessage, status === 'published' ? 'Published. It is now visible on the website.' : 'Draft saved. It is not public yet.');
        await loadAdminList(manager);
      });
      await loadAdminList(manager);
    }
  }

  async function loadAdminList(manager) {
    const list = document.getElementById(manager.listId);
    const form = document.getElementById(manager.formId);
    if (!list || !form) return;
    list.replaceChildren();
    const { data, error } = await db.from(manager.table).select('*').order('created_at', { ascending: false });
    if (error) return list.append(element('p', 'form-note error-text', 'Could not load ' + manager.label + ' entries.'));
    if (!data.length) return list.append(element('p', 'form-note', 'No ' + manager.label + ' entries yet.'));
    data.forEach(item => {
      const card = element('article', 'review-card');
      const labels = [item.page_key && item.page_key.toUpperCase() + ' PAGE', item.category && item.category.toUpperCase(), item.status.toUpperCase(), niceDate(item.created_at)].filter(Boolean);
      card.append(element('div', 'article-meta', labels.join(' · ')));
      card.append(element('h4', '', item.title));
      const detail = item.summary || item.description || item.body || '';
      if (detail) {
        const preview = element('div', 'preline');
        if (manager.fields.includes('body') && item.body) setRichContent(preview, detail);
        else preview.textContent = detail;
        card.append(preview);
      }
      const url = item.source_url || item.url || item.link_url;
      const safeLink = safeUrl(url);
      if (safeLink) {
        const anchor = element('a', 'text-link', item.source_name || 'Open linked source ↗');
        anchor.href = safeLink; anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; card.append(anchor);
      }
      const actions = element('div', 'form-actions');
      const edit = element('button', 'button button-outline', 'Edit');
      edit.type = 'button';
      edit.addEventListener('click', () => {
        form.elements.content_id.value = item.id;
        manager.fields.forEach(field => { form.elements[field].value = item[field] || ''; refreshRichEditor(form.elements[field]); });
        form.scrollIntoView({ behavior: 'smooth' });
      });
      actions.append(edit);
      const toggleStatus = element('button', item.status === 'published' ? 'button button-outline' : 'button button-dark', item.status === 'published' ? 'Unpublish' : 'Publish');
      toggleStatus.type = 'button';
      toggleStatus.addEventListener('click', async () => {
        const nextStatus = item.status === 'published' ? 'draft' : 'published';
        const update = { status: nextStatus, published_at: nextStatus === 'published' ? new Date().toISOString() : null, updated_at: new Date().toISOString() };
        if (manager.table === 'materials' && nextStatus === 'published' && String(item.url || '').startsWith('private://')) {
          const { data: sessionData } = await db.auth.getSession();
          try { update.url = await publishPrivateMaterial(item.url, sessionData.session?.user?.id); }
          catch (publishError) { return setMessage(portalMessage, publishError.message || 'The draft document could not be published.', true); }
        }
        const { error: updateError } = await db.from(manager.table).update(update).eq('id', item.id);
        setMessage(portalMessage, updateError ? 'Could not change the publication status.' : (nextStatus === 'published' ? 'Content published.' : 'Content unpublished.'), Boolean(updateError));
        if (!updateError) await loadAdminList(manager);
      });
      actions.append(toggleStatus);
      card.append(actions);
      list.append(card);
    });
  }

  async function loadMyArticles(user) {
    const list = document.querySelector('#my-articles');
    if (!list) return;
    list.replaceChildren();
    const { data, error } = await db.from('articles').select('id,title,category,status,content_type,attachment_path,attachment_name,editor_feedback,created_at,updated_at').eq('author_id', user.id).order('updated_at', { ascending: false });
    if (error) return list.append(element('p', 'form-note error-text', 'Your articles could not be loaded.'));
    if (!data.length) return list.append(element('p', 'form-note', 'You have not saved an article yet.'));
    data.forEach(article => {
      const row = element('article', 'my-article-row');
      const details = element('div');
      details.append(element('b', '', article.title));
       details.append(element('small', '', String(article.content_type || 'article').toUpperCase() + ' · ' + article.category + ' · ' + article.status.replace('_', ' ') + ' · Updated ' + niceDate(article.updated_at)));
      if (article.editor_feedback) details.append(element('p', 'editor-note', 'Editor note: ' + article.editor_feedback));
      row.append(details);
      if (['draft', 'submitted', 'changes_requested'].includes(article.status)) {
        const edit = element('button', 'button button-outline', 'Edit');
        edit.type = 'button';
        edit.addEventListener('click', async () => {
          const { data: full } = await db.from('articles').select('*').eq('id', article.id).single();
          if (!full) return;
          const form = document.querySelector('#contributor-' + (article.content_type || 'article') + '-form');
          if (!form) return;
          ['article_id', 'title', 'summary', 'category', 'sources', 'body', 'attachment_path', 'attachment_name'].forEach(name => {
            form.elements[name].value = name === 'article_id' ? full.id : full[name];
            refreshRichEditor(form.elements[name]);
          });
          openContributorView(article.content_type || 'article');
          form.scrollIntoView({ behavior: 'smooth' });
        });
        row.append(edit);
      }
      list.append(row);
    });
  }

  document.querySelectorAll('form[data-contributor-form]').forEach(articleForm => {
    articleForm.addEventListener('submit', async event => {
      event.preventDefault();
      if (!db) return setMessage(portalMessage, 'The database is not connected.', true);
      const { data: session } = await db.auth.getSession();
      const user = session.session?.user;
      if (!user) return setMessage(portalMessage, 'Sign in again to save your article.', true);
      const values = new FormData(articleForm);
      const id = String(values.get('article_id') || '');
      const contentType = articleForm.dataset.contributorForm;
      const status = event.submitter?.dataset.articleAction === 'submit' ? 'submitted' : 'draft';
      let attachmentPath = String(values.get('attachment_path') || '') || null;
      const attachment = articleForm.querySelector('[name="attachment"]')?.files?.[0];
      if (attachment) {
        try { attachmentPath = await uploadPrivateSubmissionFile(attachment, user.id); }
        catch (uploadError) { return setMessage(portalMessage, uploadError.message || 'The attachment could not be uploaded. Check the storage setup.', true); }
      }
      const record = {
        author_id: user.id,
        title: String(values.get('title') || '').trim(),
        summary: String(values.get('summary') || '').trim(),
        category: String(values.get('category') || 'International Law'),
        content_type: contentType,
        sources: String(values.get('sources') || '').trim(),
        body: String(values.get('body') || '').trim(),
        attachment_path: attachmentPath,
        attachment_name: attachment?.name || String(values.get('attachment_name') || '') || null,
        status,
        editor_feedback: null,
        updated_at: new Date().toISOString()
      };
      const result = id
        ? await db.from('articles').update(record).eq('id', id).eq('author_id', user.id)
        : await db.from('articles').insert(record);
      if (result.error) return setMessage(portalMessage, 'Article could not be saved. Check the fields and try again.', true);
      articleForm.reset();
      setMessage(portalMessage, status === 'submitted' ? 'Your ' + contentType + ' has been sent to the editor for review. It is not public until approved.' : 'Draft saved.');
      await loadMyArticles(user);
    });
  });
});

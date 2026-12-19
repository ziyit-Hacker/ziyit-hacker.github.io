(function() {
    var BASE_COOKIE = "ziyit_api_base_ok";
    var BASE_COOKIE_DAYS = 7;
    var SCRIPT_SRC = "";
    try {
        SCRIPT_SRC = document.currentScript && document.currentScript.src || "";
    } catch (e) {}
    var resolvedBase = "";
    var readyBasePromise = null;
    var fileBases = [];
    var PROBE_TIMEOUT_MS = 12e3;
    var PROBE_RETRY_TIMEOUT_MS = 8e3;
    function probeBase(base, timeoutMs) {
        return new Promise(function(resolve) {
            if (typeof AbortController === "undefined") return resolve(true);
            var ctrl = new AbortController;
            var done = false;
            function finish(ok) {
                if (done) return;
                done = true;
                if (!ok) {
                    try {
                        ctrl.abort();
                    } catch (e) {}
                }
                resolve(ok);
            }
            var timer = setTimeout(function() {
                finish(false);
            }, timeoutMs || 2e3);
            try {
                fetch(base + "/", {
                    method: "GET",
                    mode: "cors",
                    cache: "no-store",
                    headers: {
                        "ngrok-skip-browser-warning": "1"
                    },
                    signal: ctrl.signal
                }).then(function(res) {
                    clearTimeout(timer);
                    finish(res.status < 500);
                }, function() {
                    clearTimeout(timer);
                    finish(false);
                });
            } catch (e) {
                clearTimeout(timer);
                finish(false);
            }
        });
    }
    function pickBase(bases) {
        var round = 0;
        function scanRound() {
            var i = 0;
            var p = new Promise(function(resolve) {
                function step() {
                    if (i >= bases.length) return resolve("");
                    var b = bases[i++];
                    probeBase(b, round === 0 ? PROBE_TIMEOUT_MS : PROBE_RETRY_TIMEOUT_MS).then(function(ok) {
                        if (ok) resolve(b); else step();
                    });
                }
                step();
            });
            return p.then(function(found) {
                if (found) return found;
                round++;
                if (round >= 3) return "";
                return new Promise(function(r) {
                    setTimeout(r, 300);
                }).then(scanRound);
            });
        }
        return scanRound();
    }
    function backendReady() {
        if (readyBasePromise) return readyBasePromise;
        readyBasePromise = loadFileBases().then(function() {
            var bases = getBases();
            if (!bases.length) {
                resolvedBase = "";
                return "";
            }
            return pickBase(bases).then(function(b) {
                resolvedBase = b || "";
                if (b) rememberBase(b); else clearBaseCookie();
                return resolvedBase;
            });
        });
        return readyBasePromise;
    }
    function resolveBase() {
        return loadFileBases().then(function() {
            var bases = getBases();
            if (!bases.length) {
                resolvedBase = "";
                return "";
            }
            return pickBase(bases).then(function(b) {
                resolvedBase = b || "";
                if (b) rememberBase(b); else clearBaseCookie();
                readyBasePromise = Promise.resolve(resolvedBase);
                return resolvedBase;
            });
        });
    }
    function backendTxtUrl() {
        if (SCRIPT_SRC) {
            try {
                return new URL("../backend.txt", SCRIPT_SRC).href;
            } catch (e) {}
        }
        return "backend.txt";
    }
    function parseFileBases(txt) {
        var out = [];
        String(txt || "").split(/\r?\n/).forEach(function(line) {
            var m = line.trim().match(/https?:\/\/[^\s]+/i);
            if (!m) return;
            var u = m[0].replace(/\/+$/, "");
            if (out.indexOf(u) === -1) out.push(u);
        });
        return out;
    }
    function loadFileBases() {
        return fetch(backendTxtUrl(), {
            cache: "no-store",
            headers: {
                "ngrok-skip-browser-warning": "1"
            }
        }).then(function(res) {
            return res.ok ? res.text() : "";
        }).catch(function() {
            return "";
        }).then(function(txt) {
            fileBases = parseFileBases(txt);
            return fileBases;
        });
    }
    function httpsOnly(u) {
        u = String(u || "");
        if (/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(u)) return u;
        return u.replace(/^http:\/\//i, "https://");
    }
    function getBases() {
        var list = [];
        var cookie = getBaseCookie();
        if (cookie) list.push(httpsOnly(cookie));
        try {
            var custom = localStorage.getItem("ziyit_api_base");
            if (custom) {
                var c = httpsOnly(String(custom).replace(/\/+$/, ""));
                if (list.indexOf(c) === -1) list.push(c);
            }
        } catch (e) {}
        fileBases.forEach(function(b) {
            var v = httpsOnly(b);
            if (list.indexOf(v) === -1) list.push(v);
        });
        return list;
    }
    function getBaseCookie() {
        try {
            var v = getCookie(BASE_COOKIE);
            if (!v) return "";
            v = String(v).replace(/\/+$/, "");
            return /^https?:\/\//i.test(v) ? v : "";
        } catch (e) {
            return "";
        }
    }
    function setBaseCookie(base) {
        if (!base) return;
        try {
            setCookie(BASE_COOKIE, base, BASE_COOKIE_DAYS);
        } catch (e) {}
    }
    function clearBaseCookie() {
        try {
            document.cookie = BASE_COOKIE + "=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
        } catch (e) {}
    }
    function customBase() {
        try {
            var c = localStorage.getItem("ziyit_api_base");
            if (c) return String(c).replace(/\/+$/, "");
        } catch (e) {}
        return "";
    }
    function cachedBase() {
        return getBaseCookie() || customBase();
    }
    function rememberBase(base) {
        if (!base) return;
        resolvedBase = base;
        if (base === customBase()) return;
        setBaseCookie(base);
    }
    function invalidateBase() {
        resolvedBase = "";
        readyBasePromise = null;
        fileBases = [];
        clearBaseCookie();
    }
    function currentBase() {
        if (resolvedBase) return resolvedBase;
        var bases = getBases();
        return bases[0] || "";
    }
    function orderedBases() {
        var bases = getBases();
        var work = currentBase();
        if (work && bases.indexOf(work) !== 0) {
            bases = [ work ].concat(bases.filter(function(b) {
                return b !== work;
            }));
        }
        return bases;
    }
    var REQUEST_TIMEOUT_MS = 2e4;
    var DEFAULT_POLICY = {
        timeout: REQUEST_TIMEOUT_MS,
        retries: 2
    };
    var HOST_POLICIES = {
        "ziyitstudio.ccwu.cc": {
            timeout: 45e3,
            retries: 3
        }
    };
    function policyFor(base) {
        var host = "";
        try {
            host = new URL(base).hostname;
        } catch (e) {
            host = "";
        }
        for (var k in HOST_POLICIES) {
            if (host === k || host.slice(-(k.length + 1)) === "." + k) return HOST_POLICIES[k];
        }
        return DEFAULT_POLICY;
    }
    function fetchWithTimeout(url, options) {
        if (typeof AbortController === "undefined") return fetch(url, options);
        var ctrl = new AbortController;
        var policy = policyFor(url);
        var timeoutMs = options && options.__timeoutMs || policy.timeout;
        var timer = setTimeout(function() {
            ctrl.abort();
        }, timeoutMs);
        var opts = {};
        for (var k in options) opts[k] = options[k];
        opts.signal = ctrl.signal;
        return fetch(url, opts).then(function(res) {
            clearTimeout(timer);
            return res;
        }, function(err) {
            clearTimeout(timer);
            throw err;
        });
    }
    function fetchApi(path, options) {
        options = options || {};
        return backendReady().then(function() {
            var bases = orderedBases();
            var i = 0;
            function run() {
                var base = bases[i] || currentBase();
                return fetchWithTimeout(base + path, options).catch(function(err) {
                    if (err && err.status) throw err;
                    if (i + 1 < bases.length) {
                        i++;
                        return run();
                    }
                    throw err;
                });
            }
            return run();
        }).catch(function(err) {
            if (err && err.status) throw err;
            invalidateBase();
            return backendReady().then(function() {
                return fetchWithTimeout(currentBase() + path, options);
            });
        });
    }
    function fetchApiRaw(path, options) {
        return backendReady().then(function() {
            return fetch(currentBase() + path, options);
        });
    }
    function errorText(detail) {
        if (typeof detail === "string") return detail;
        if (detail && typeof detail === "object") {
            if (typeof detail.message === "string" && detail.message) return detail.message;
            if (typeof detail.msg === "string" && detail.msg) return detail.msg;
            if (typeof detail.error === "string" && detail.error) return detail.error;
            try {
                return JSON.stringify(detail);
            } catch (e) {
                return String(detail);
            }
        }
        return detail == null ? "" : String(detail);
    }
    function getCookie(name) {
        var value = "; " + document.cookie;
        var parts = value.split("; " + name + "=");
        if (parts.length === 2) return decodeURIComponent(parts.pop().split(";").shift());
        return null;
    }
    function setCookie(name, value, days) {
        var expires = "";
        if (days) {
            var d = new Date;
            d.setTime(d.getTime() + days * 24 * 60 * 60 * 1e3);
            expires = "; expires=" + d.toUTCString();
        }
        document.cookie = name + "=" + encodeURIComponent(value) + expires + "; path=/";
    }
    var REMEMBER_COOKIE = "ziyit_remember";
    var REMEMBER_KEY = "ziyit_remember_token";
    function getRememberToken() {
        return getCookie(REMEMBER_COOKIE) || localStorage.getItem(REMEMBER_KEY) || "";
    }
    function setRememberToken(token) {
        if (!token) return;
        setCookie(REMEMBER_COOKIE, token, 3650);
        localStorage.setItem(REMEMBER_KEY, token);
        setCookie("authToken", token, 3650);
        localStorage.setItem("authToken", token);
    }
    function clearRememberToken() {
        document.cookie = REMEMBER_COOKIE + "=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
        localStorage.removeItem(REMEMBER_KEY);
        clearLegacyTokenKeys();
    }
    function getToken() {
        return getRememberToken() || getCookie("authToken") || localStorage.getItem("authToken") || "";
    }
    function setToken(token, remember) {
        if (getRememberToken()) return;
        var days = remember ? 60 : null;
        if (days) {
            setCookie("authToken", token, days);
        } else {
            setCookie("authToken", token, null);
        }
        localStorage.setItem("authToken", token);
    }
    function clearLegacyTokenKeys() {
        document.cookie = "authToken=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
        document.cookie = "authToken=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/ziyit/;";
        document.cookie = "authToken=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/ziyit;";
        document.cookie = "authToken=; expires=Thu, 01 Jan 1970 00:00:00 UTC;";
        localStorage.removeItem("authToken");
    }
    function clearToken() {
        clearRememberToken();
        clearCredentials();
    }
    function setCredentials(username, password, remember) {
        var days = remember ? 60 : null;
        setCookie("ziyit_cred", encodeURIComponent(username + "|" + password), days);
    }
    function getCredentials() {
        var raw = getCookie("ziyit_cred");
        if (!raw) return null;
        try {
            var s = decodeURIComponent(raw);
            var idx = s.indexOf("|");
            if (idx < 0) return null;
            return {
                username: s.slice(0, idx),
                password: s.slice(idx + 1)
            };
        } catch (e) {
            return null;
        }
    }
    function clearCredentials() {
        document.cookie = "ziyit_cred=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;";
    }
    function isBackendUrl(url) {
        var u = String(url || "");
        if (!u) return false;
        if (u.charAt(0) === "/") return true;
        var bases = getBases();
        for (var i = 0; i < bases.length; i++) {
            if (u.indexOf(bases[i]) === 0) return true;
        }
        return false;
    }
    function isExcludedPath(path) {
        var p = String(path || "").split("?")[0];
        var exact = [ "/img/upload", "/mods/upload", "/users/avatar", "/updates", "/uploads/init", "/rc/cloud/encrypt", "/verify/chunk", "/video", "/video/ready", "/video/chunk", "/pow/stream", "/health", "/favicon.ico", "/eula", "/confirm", "/email/verify" ];
        if (exact.indexOf(p) >= 0) return true;
        if (p.indexOf("/downloads/") === 0 || p.indexOf("/download") === 0 || p.indexOf("/uploads/") === 0 || p.indexOf("/secure/") === 0) return true;
        if (p.indexOf("/img/") === 0 && p !== "/img/my") return true;
        return false;
    }
    function backendImageUrl(url) {
        var raw = String(url || "");
        if (!raw) return "";
        if (raw.indexOf("blob:") === 0 || raw.indexOf("data:") === 0) return raw;
        if (raw.charAt(0) === "/") {
            var b1 = currentBase();
            return b1 ? b1 + raw : raw;
        }
        var m = raw.match(/^https?:\/\/[^\/]+(\/[^?#]*)/i);
        if (!m) return raw;
        var path = m[1];
        if (!/^\/img\//i.test(path)) return raw;
        var b2 = currentBase();
        return b2 ? b2 + path : raw;
    }
    function imageBlobUrl(url) {
        if (!url) return Promise.resolve("");
        var raw = String(url);
        if (raw.indexOf("data:") === 0) return Promise.resolve(raw);
        return backendReady().then(function() {
            var target = backendImageUrl(raw);
            if (!isBackendUrl(target)) return raw;
            if (target.charAt(0) === "/") throw new Error("后端地址不可用");
            if (!/ngrok/i.test(target)) return target;
            return fetchWithTimeout(target, {
                cache: "no-store",
                headers: {
                    "ngrok-skip-browser-warning": "1"
                }
            }).then(function(res) {
                if (!res.ok) throw new Error("图片加载失败(" + res.status + ")");
                return res.blob();
            }).then(function(blob) {
                return URL.createObjectURL(blob);
            });
        });
    }
    function applyImage(el, url, fallback) {
        if (!el) return Promise.reject(new Error("缺少图片元素"));
        function set(u) {
            if (el.dataset && el.dataset.ziyitBlob) {
                try {
                    URL.revokeObjectURL(el.dataset.ziyitBlob);
                } catch (e) {}
                el.dataset.ziyitBlob = "";
            }
            if (u && u.indexOf("blob:") === 0 && el.dataset) el.dataset.ziyitBlob = u;
            el.src = u || fallback || "";
        }
        return imageBlobUrl(url).then(set, function(err) {
            set("");
            throw err;
        });
    }
    var enrollToken = null;
    function setEnrollToken(t) {
        enrollToken = t || null;
    }
    var reloginPromise = null;
    function loginWithCredentials() {
        var cred = getCredentials();
        if (!cred) return Promise.reject(new Error("no credentials"));
        if (reloginPromise) return reloginPromise;
        reloginPromise = post("/auth/login", {
            username: cred.username,
            password: cred.password,
            remember: true
        }).then(function(data) {
            if (data && data.mfaRequired) throw new Error("mfa required");
            var token = data && (data.accessToken || data.access_token || data.token);
            if (!token) throw new Error("login failed");
            var rememberToken = data.rememberToken || data.remember_token || "";
            if (rememberToken) setRememberToken(rememberToken);
            setToken(token, true);
            return token;
        }).finally(function() {
            reloginPromise = null;
        });
        return reloginPromise;
    }
    var unauthorizedFired = false;
    function handleUnauthorized() {
        if (unauthorizedFired) return;
        unauthorizedFired = true;
        try {
            console.warn("[ziyit_api] 触发未授权(401)：Cookie凭据存在=", !!getCredentials(), "，authToken存在=", !!getToken(), "，时间=", (new Date).toISOString());
        } catch (e) {}
        if (typeof window !== "undefined" && window.ZIYIT_ON_UNAUTHORIZED) {
            try {
                window.ZIYIT_ON_UNAUTHORIZED();
            } catch (e) {}
        }
    }
    var __blockedBannerShown = false;
    function showBlockedBanner(msg) {
        try {
            if (typeof document === "undefined" || __blockedBannerShown || !document.body) return;
            __blockedBannerShown = true;
            var d = document.createElement("div");
            d.id = "ziyit-blocked-banner";
            d.setAttribute("role", "alert");
            d.style.cssText = "position:fixed;left:0;right:0;top:0;z-index:2147483647;background:#b3261e;color:#fff;font:14px/1.6 system-ui,-apple-system,sans-serif;padding:12px 46px 12px 16px;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,.25)";
            var t = document.createElement("span");
            t.textContent = "访问被拒绝：" + msg;
            d.appendChild(t);
            var b = document.createElement("button");
            b.type = "button";
            b.textContent = "×";
            b.setAttribute("aria-label", "关闭提示");
            b.style.cssText = "position:absolute;right:10px;top:6px;background:transparent;border:0;color:#fff;font-size:22px;line-height:1;cursor:pointer";
            b.onclick = function() {
                d.parentNode && d.parentNode.removeChild(d);
                __blockedBannerShown = false;
            };
            d.appendChild(b);
            document.body.appendChild(d);
        } catch (e) {}
    }
    function request(path, options, baseIndex, retried, withMeta) {
        var reqMethod = (options && options.method || "GET").toUpperCase();
        return backendReady().then(function() {
            return doRequest(path, options, baseIndex, retried, withMeta);
        }).catch(function(err) {
            if (err && err.status === 429 && err.retryAfter > 0 && (reqMethod === "GET" || reqMethod === "HEAD") && !(options && options.__rateRetried)) {
                options = options || {};
                options.__rateRetried = true;
                return new Promise(function(resolve) {
                    setTimeout(resolve, Math.min(err.retryAfter * 1e3, 5e3));
                }).then(function() {
                    return backendReady().then(function() {
                        return doRequest(path, options, baseIndex, retried, withMeta);
                    });
                });
            }
            throw err;
        });
    }
    function doRequest(path, options, baseIndex, retried, withMeta) {
        options = options || {};
        options.headers = options.headers || {};
        options.headers["ngrok-skip-browser-warning"] = "1";
        var token = enrollToken || getToken();
        if (!options.headers["Authorization"] && token) {
            options.headers["Authorization"] = "Bearer " + token;
        }
        var bases = orderedBases();
        if (!bases.length) {
            invalidateBase();
            throw new Error("未配置后端地址：backend.txt 为空或不可读");
        }
        var start = baseIndex || 0;
        if (start >= bases.length) start = 0;
        return attempt(start);
        function attempt(i) {
            var base = bases[i];
            function buildErr(data, status, headers) {
                var detail = data && data.detail;
                var err = new Error(errorText(detail) || (status === 428 ? "请求被拒绝（428），请刷新页面重试" : "请求失败 " + status));
                err.status = status;
                err.data = data;
                var detailObj = detail && typeof detail === "object" ? detail : null;
                var eulaCode = detailObj ? (detailObj.code || detailObj.error_code || "") : "";
                var detailMsg = errorText(detail);
                // 后端对「登录成功但未同意 EULA」返回 428，detail 可能是对象也可能是纯文案，
                // 因此除 code 外还需按状态码与文案兜底识别，否则同意页不会弹出。
                var isEula = status === 428 || eulaCode === "EULA_NOT_ACCEPTED" ||
                    !!(detailObj && detailObj.eula) ||
                    /EULA|用户最终许可协议/i.test(detailMsg);
                if (status === 403 && detailObj && detailObj.message && !isEula) {
                    try {
                        showBlockedBanner(detailObj.message);
                    } catch (e) {}
                }
                if (isEula) {
                    // EULA 未同意：403（业务接口）/428（登录成功但需先同意）
                    err.eulaRequired = true;
                    err.eula = detailObj && (detailObj.eula || detailObj) || data && data.eula || {};
                    try { eulaMarkPending(true); } catch (e) {}
                    // 登录场景下 detail 里可能带着刚签发的凭据，先落盘再拉起同意页
                    try {
                        var bag = detailObj || (data && typeof data === "object" ? data : {});
                        var rt = bag.rememberToken || data && data.rememberToken;
                        if (rt) setRememberToken(rt);
                        var _tk = bag.accessToken || bag.access_token || bag.token ||
                            data && (data.accessToken || data.access_token || data.token);
                        if (_tk) setToken(_tk, false);
                    } catch (e) {}
                    try {
                        showEulaGate(err.eula);
                    } catch (e) {}
                }
                try {
                    err.retryAfter = parseInt(headers && headers.get("retry-after") || "0", 10) || 0;
                } catch (e) {}
                return err;
            }
            var p = fetchWithTimeout(base + path, options).then(function(res) {
                return res.json().catch(function() {
                    return null;
                }).then(function(data) {
                    if (!res.ok) throw buildErr(data, res.status, res.headers);
                    return withMeta ? {
                        data,
                        date: res.headers.get("date")
                    } : data;
                });
            });
            return p.catch(function(err) {
                if (err && err.status) {
                    var isLoginPath = path.indexOf("/auth/login") === 0;
                    var isAuthRejected = /invalid or expired token|user not found|user deleted|invalid authorization header|missing authorization header|authorization required/i.test(String(err.message || ""));
                    var sentToken = String(options.headers && options.headers["Authorization"] || "").replace(/^Bearer\s+/i, "");
                    var rememberNow = getRememberToken();
                    if (err.status === 503 && (options.__backoff || 0) < 3) {
                        options.__backoff = (options.__backoff || 0) + 1;
                        var delay = [ 500, 1e3, 2e3 ][options.__backoff - 1] || 2e3;
                        return new Promise(function(r) {
                            setTimeout(r, delay);
                        }).then(function() {
                            return attempt(i);
                        });
                    }
                    if (err.status === 401 && isAuthRejected && !retried && !enrollToken && !isLoginPath && rememberNow && sentToken === rememberNow) {
                        clearToken();
                        handleUnauthorized();
                        throw err;
                    }
                    if (err.status === 401 && isAuthRejected && !retried && !isLoginPath && !rememberNow && getCredentials() && !enrollToken) {
                        return loginWithCredentials().then(function() {
                            return request(path, options, 0, true, withMeta);
                        }, function(loginErr) {
                            if (loginErr && loginErr.status === 429) throw loginErr;
                            // 428 = 登录成功但需先同意 EULA：同意页已拉起，切勿清掉刚拿到的凭据
                            if (loginErr && loginErr.eulaRequired) throw loginErr;
                            clearToken();
                            handleUnauthorized();
                            throw err;
                        });
                    }
                    if (err.status === 401 && isAuthRejected && !retried && !getCredentials() && !getRememberToken()) {
                        clearToken();
                        handleUnauthorized();
                    }
                    if (err.status >= 500 && err.status !== 503 && i + 1 < bases.length) return switchTo(i);
                    throw err;
                }
                if (i + 1 < bases.length) return switchTo(i);
                invalidateBase();
                var netRetries = (options.__netRetries || 0) + 1;
                options.__netRetries = netRetries;
                if (netRetries <= 2) {
                    return new Promise(function(resolve) {
                        setTimeout(resolve, 300);
                    }).then(function() {
                        return request(path, options, 0, retried, withMeta);
                    });
                }
                throw err;
            });
        }
        function switchTo(i) {
            return attempt(i + 1).then(function(res) {
                rememberBase(bases[i + 1]);
                return res;
            });
        }
    }
    function post(path, body) {
        return request(path, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(body)
        });
    }
    function put(path, body) {
        return request(path, {
            method: "PUT",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(body)
        });
    }
    function login(username, password, remember) {
        return post("/auth/login", {
            username,
            password,
            remember: !!remember
        });
    }
    function register(username, email, password, challengeId, sessionId) {
        var body = {
            username,
            email,
            password
        };
        if (challengeId) body.challengeId = challengeId;
        if (sessionId) body.sessionId = sessionId;
        return post("/auth/register", body);
    }
    function me() {
        return request("/auth/me").then(function(user) {
            if (user && !user.lastLoginTime && user.loginHistory && user.loginHistory.length) {
                user.lastLoginTime = user.loginHistory[user.loginHistory.length - 1].time;
            }
            return user;
        });
    }
    function updateUsername(newUsername) {
        return put("/users/username", {
            username: newUsername
        });
    }
    function updateProfile(profile) {
        return put("/users/profile", profile);
    }
    function updatePassword(oldPassword, newPassword) {
        return put("/users/password", {
            old_password: oldPassword,
            new_password: newPassword
        });
    }
    function updateEmail(newEmail) {
        return put("/users/email", {
            email: newEmail
        });
    }
    function updateAvatar(avatarId) {
        return put("/users/avatar", {
            avatar: avatarId || ""
        });
    }
    function getMods() {
        return request("/mods");
    }
    function getDlc() {
        return request("/dlc");
    }
    function myDlc() {
        return request("/dlc/mine");
    }
    function getFreeMods() {
        return request("/mods/free");
    }
    function pointsBalance() {
        return request("/points/balance");
    }
    function pointsLedger(limit, offset) {
        var l = parseInt(limit, 10);
        var o = parseInt(offset, 10);
        if (isNaN(l) || l <= 0) l = 20;
        if (isNaN(o) || o < 0) o = 0;
        l = Math.min(l, 100);
        return request("/points/ledger?limit=" + l + "&offset=" + o);
    }
    function pointsUsage(days) {
        var d = parseInt(days, 10);
        if (isNaN(d) || d <= 0) d = 30;
        d = Math.min(d, 365);
        return request("/points/usage?days=" + d);
    }
    function adminPointsUsage(days, userId) {
        var d = parseInt(days, 10);
        if (isNaN(d) || d <= 0) d = 30;
        d = Math.min(d, 365);
        var q = "days=" + d;
        if (userId) q += "&userId=" + encodeURIComponent(userId);
        return request("/admin/points/usage?" + q);
    }
    function pointsPurchase(units) {
        var u = parseInt(units, 10);
        if (isNaN(u) || u < 1) u = 1;
        u = Math.min(u, 1e3);
        return post("/points/purchase", {
            units: u
        });
    }
    function pointsPricing() {
        return request("/points/pricing");
    }
    // ---- 点数赠送配置 / 站长赠送 / 站内通知（v0.4.0）----
    function adminPointsSettings() {
        return request("/admin/settings/points");
    }
    function adminSavePointsSettings(payload) {
        return put("/admin/settings/points", payload || {});
    }
    function adminGiftPoints(payload) {
        return post("/admin/points/gift", payload || {});
    }
    function adminGiftRecords(limit) {
        var l = parseInt(limit, 10);
        if (isNaN(l) || l <= 0) l = 100;
        return request("/admin/points/gift/records?limit=" + Math.min(l, 500));
    }
    function notifications(limit) {
        var l = parseInt(limit, 10);
        if (isNaN(l) || l <= 0) l = 20;
        return request("/notifications?limit=" + Math.min(l, 200));
    }
    function readNotifications(ids) {
        return post("/notifications/read", {
            ids: ids || []
        });
    }
    function submitMod(payload) {
        return post("/mods/submit", payload);
    }
    var UPLOAD_CHUNK_BYTES = 1024 * 1024;
    function sha256Hex(buf) {
        if (!(window.crypto && window.crypto.subtle)) {
            return Promise.reject(new Error("当前环境不支持 WebCrypto，无法计算 sha256"));
        }
        return window.crypto.subtle.digest("SHA-256", buf).then(function(digest) {
            return Array.prototype.map.call(new Uint8Array(digest), function(b) {
                return ("00" + b.toString(16)).slice(-2);
            }).join("").toUpperCase();
        });
    }
    function uploadChunked(file, target, opts) {
        opts = opts || {};
        var fileName = opts.fileName || file.name || "";
        var shaPromise = opts.sha256 ? Promise.resolve(String(opts.sha256).toUpperCase()) : file.arrayBuffer().then(sha256Hex);
        return shaPromise.then(function(sha) {
            var fd = new FormData;
            fd.append("target", target);
            fd.append("size", String(file.size));
            fd.append("sha256", sha);
            if (fileName) fd.append("fileName", fileName);
            return request("/uploads/init", {
                method: "POST",
                body: fd
            }).then(function(init) {
                var chunkSize = Number(init.chunkSize) || UPLOAD_CHUNK_BYTES;
                var total = Number(init.totalChunks) || 0;
                var uploadId = init.uploadId;
                function sendChunk(i) {
                    if (i >= total) return Promise.resolve();
                    var blob = file.slice(i * chunkSize, Math.min((i + 1) * chunkSize, file.size));
                    var cf = new FormData;
                    cf.append("file", blob, "chunk-" + i);
                    return request("/uploads/" + uploadId + "/" + i, {
                        method: "PUT",
                        body: cf,
                        __timeoutMs: 12e4
                    }).then(function() {
                        if (opts.onProgress) {
                            try {
                                opts.onProgress(Math.min((i + 1) * chunkSize, file.size), file.size);
                            } catch (e) {}
                        }
                        return sendChunk(i + 1);
                    });
                }
                return sendChunk(0).then(function() {
                    return request("/uploads/" + uploadId + "/complete", {
                        method: "POST"
                    });
                }).then(function(done) {
                    return {
                        uploadId,
                        sha256: done && done.sha256 || sha,
                        size: done && done.size || file.size
                    };
                });
            });
        });
    }
    function uploadAbort(uploadId) {
        return request("/uploads/" + encodeURIComponent(uploadId), {
            method: "DELETE"
        });
    }
    function myMods() {
        return request("/mods/mine");
    }
    function uploadMod(file, meta, opts) {
        meta = meta || {};
        return uploadChunked(file, "mods", opts).then(function(up) {
            var fd = new FormData;
            fd.append("uploadId", up.uploadId);
            fd.append("modName", meta.modName == null ? "" : String(meta.modName));
            fd.append("modVersion", meta.modVersion == null ? "" : String(meta.modVersion));
            fd.append("modDescription", meta.modDescription == null ? "" : String(meta.modDescription));
            fd.append("isDLC", meta.isDLC ? "true" : "false");
            return request("/mods/upload", {
                method: "POST",
                body: fd,
                __timeoutMs: 3e5
            });
        });
    }
    function sendVerifyEmail() {
        return post("/email/send-verify", {});
    }
    function downloadMod(modId) {
        var token = getToken();
        return backendReady().then(function() {
            var bases = getBases();
            var i = 0;
            function attempt() {
                if (i >= bases.length) return Promise.reject(new Error("connection failed"));
                var base = bases[i++];
                return fetch(base + "/mods/" + modId + "/download", {
                    headers: {
                        Authorization: "Bearer " + token,
                        "ngrok-skip-browser-warning": "1"
                    }
                }).catch(function() {
                    return attempt();
                });
            }
            return attempt();
        }).then(function(res) {
            // 后端 /mods/{id}/download 返回 {downloadUrl}，实际文件在 /downloads/... 且同样要求登录凭证；
            // 若直接把链接交给 <a> 跳转，浏览器不会带 Authorization，会得到 401 Authorization required。
            if (!res.ok) return res;
            var ct = (res.headers.get("content-type") || "").toLowerCase();
            if (ct.indexOf("application/json") === -1) return res;
            return res.clone().json().catch(function() {
                return null;
            }).then(function(data) {
                var link = data && (data.downloadUrl || data.download_url || data.url);
                if (typeof link !== "string" || !link) return res;
                var abs = link;
                try {
                    abs = new URL(link, res.url).href;
                } catch (e) {}
                if (!/^https?:/i.test(abs)) return res;
                return fetch(abs, {
                    headers: {
                        Authorization: "Bearer " + token,
                        "ngrok-skip-browser-warning": "1"
                    }
                });
            });
        });
    }
    function downloadVirus(id, agreementVersion) {
        var token = getToken();
        return backendReady().then(function() {
            var bases = getBases();
            var qs = "?agree=1&agreement=" + encodeURIComponent(agreementVersion == null ? "" : String(agreementVersion));
            var path = "/virus-library/" + encodeURIComponent(id) + "/download" + qs;
            var i = 0;
            function attempt() {
                if (i >= bases.length) return Promise.reject(new Error("connection failed"));
                var base = bases[i++];
                return fetch(base + path, {
                    headers: {
                        Authorization: "Bearer " + token,
                        "ngrok-skip-browser-warning": "1"
                    }
                }).catch(function() {
                    return attempt();
                });
            }
            return attempt();
        });
    }
    function virusLibrary() {
        return request("/virus-library");
    }
    function adminVirusList() {
        return request("/admin/virus-library");
    }
    // 病毒库分片上传：init → 逐片 PUT → complete → 入库（入库用管理员凭证）
    function initVirusUpload(file, opts) {
        opts = opts || {};
        var shaPromise = opts.sha256 ? Promise.resolve(String(opts.sha256).toUpperCase()) : file.arrayBuffer().then(sha256Hex);
        return shaPromise.then(function(sha) {
            var fd = new FormData();
            fd.append("target", "virus");
            fd.append("size", String(file.size));
            fd.append("fileName", file.name || "");
            fd.append("sha256", sha);
            return request("/uploads/init", {
                method: "POST",
                body: fd,
                __timeoutMs: 6e5
            }).then(function(init) {
                var chunkSize = Number(init && init.chunkSize) || UPLOAD_CHUNK_BYTES;
                return {
                    uploadId: init && init.uploadId,
                    chunkSize: chunkSize,
                    totalChunks: Number(init && init.totalChunks) || Math.ceil(file.size / chunkSize),
                    sha256: sha
                };
            });
        });
    }
    function putVirusChunk(uploadId, index, blob, fileName) {
        var fd = new FormData();
        fd.append("file", blob, fileName || ("chunk-" + index));
        return request("/uploads/" + encodeURIComponent(uploadId) + "/" + index, {
            method: "PUT",
            body: fd,
            __timeoutMs: 12e4
        });
    }
    function completeVirusUpload(uploadId) {
        return request("/uploads/" + encodeURIComponent(uploadId) + "/complete", {
            method: "POST",
            __timeoutMs: 3e5
        });
    }
    function commitVirus(uploadId, name, desc) {
        var fd = new FormData();
        fd.append("uploadId", uploadId);
        fd.append("name", name == null ? "" : String(name));
        fd.append("description", desc == null ? "" : String(desc));
        return request("/admin/virus-library/upload", {
            method: "POST",
            body: fd,
            __timeoutMs: 3e5
        });
    }
    function adminDeleteVirus(id) {
        return request("/admin/virus-library/" + encodeURIComponent(id), {
            method: "DELETE"
        });
    }
    function requestDeletion() {
        return post("/users/deletion", {});
    }
    function cancelDeletion() {
        return post("/users/cancel-deletion", {});
    }
    function logout() {
        var remember = getRememberToken();
        if (!getToken()) return Promise.resolve();
        return post("/auth/logout", {
            rememberToken: remember
        }).catch(function() {}).then(function() {
            clearToken();
        });
    }
    function getIpLocation(userId, ip) {
        return request("/auth/ip-info?userId=" + encodeURIComponent(userId) + "&ip=" + encodeURIComponent(ip));
    }
    function formatIpLocation(d) {
        if (d == null) return "未知";
        if (typeof d === "string") return d || "未知";
        var raw = d.raw && typeof d.raw === "object" ? d.raw : null;
        var full = d.location || d.address || d.formatted_address || d.detail || d.full_location || d.addr || d.org || raw && (raw.addr || raw.org || raw.address || raw.location);
        if (typeof full === "string") return full || "未知";
        if (full && typeof full === "object") return formatIpLocation(full);
        var wrap = d.data || d.result || raw;
        if (wrap && typeof wrap === "object" && !wrap.province && !wrap.region && !wrap.city && !wrap.country && !wrap.pro) {
            var inner = formatIpLocation(wrap);
            if (inner !== "未知") return inner;
        }
        var pick = function() {
            for (var i = 0; i < arguments.length; i++) {
                var v = arguments[i];
                if (v != null && v !== "") return String(v);
            }
            return "";
        };
        var country = pick(d.country, d.country_name, d.countryName, d.nation);
        var province = pick(d.province, d.province_name, d.provinceName, d.region, d.region_name, d.regionName, d.state, d.state_name, d.stateName, wrap && wrap.pro);
        var city = pick(d.city, d.city_name, d.cityName, wrap && wrap.city);
        var district = pick(d.district, d.district_name, d.districtName, d.area, d.area_name, d.areaName, d.county);
        var parts = [];
        var cn = [ "中国", "中华人民共和国", "china", "cn" ];
        var isCn = cn.indexOf(String(country).toLowerCase()) >= 0 || cn.indexOf(country) >= 0;
        if (country && !isCn) parts.push(country);
        [ province, city, district ].forEach(function(v) {
            if (v && parts.indexOf(v) < 0) parts.push(v);
        });
        if (parts.length) return parts.join(" ");
        return "未知";
    }
    function getIpStatus(ip) {
        return request("/ip/" + encodeURIComponent(ip) + "/status");
    }
    function banIp(ip, reason) {
        var body = reason ? {
            ip,
            reason
        } : {
            ip
        };
        return post("/users/ip/ban", body);
    }
    function unbanIp(ip) {
        return post("/users/ip/unban", {
            ip
        });
    }
    function deleteLoginHistory(index) {
        return request("/users/login-history/" + index, {
            method: "DELETE"
        });
    }
    function adminBanIp(ip, reason, durationMinutes) {
        var body = {
            ip
        };
        if (reason) body.reason = reason;
        if (durationMinutes) body.durationMinutes = durationMinutes;
        return post("/admin/ip/ban", body);
    }
    function adminUnbanIp(ip) {
        return post("/admin/ip/unban", {
            ip
        });
    }
    function adminListIpBans() {
        return request("/admin/ip/bans");
    }
    function adminGetUserDlc(userId) {
        return request("/admin/users/" + userId + "/dlc");
    }
    function adminGrantDlc(userId, modId, expireAt) {
        var body = expireAt ? {
            modId,
            expireAt
        } : {
            modId
        };
        return post("/admin/users/" + userId + "/dlc", body);
    }
    function adminRevokeDlc(userId, modId) {
        return request("/admin/users/" + userId + "/dlc/" + modId, {
            method: "DELETE"
        });
    }
    function adminMe() {
        return request("/admin/me");
    }
    function adminListAdmins() {
        return request("/admin/admins");
    }
    function adminAddAdmin(userId, level) {
        return post("/admin/admins", {
            userId,
            level
        });
    }
    function adminUpdateAdmin(userId, level) {
        return put("/admin/admins/" + userId, {
            level
        });
    }
    function adminRemoveAdmin(userId) {
        return request("/admin/admins/" + userId, {
            method: "DELETE"
        });
    }
    function adminPromoteUser(userId, type, days) {
        const body = {
            type
        };
        if (type === "vip") body.days = Number.isFinite(days) ? days : 0;
        return post("/admin/users/" + userId + "/promote", body);
    }
    function adminListBackroomsMembers() {
        return request("/admin/backrooms/members");
    }
    function adminUpdateBackroomsMember(userId, permission) {
        return put("/admin/backrooms/members", {
            userId,
            permission
        });
    }
    function adminAddBackroomsMember(member) {
        const body = {
            userId: member && member.userId,
            permission: member && member.permission || "Member"
        };
        if (member && member.email) body.email = member.email;
        return post("/admin/backrooms/members", body);
    }
    function adminRemoveBackroomsMember(userId) {
        return request("/admin/backrooms/members?userId=" + encodeURIComponent(userId), {
            method: "DELETE"
        });
    }
    function adminListOnline() {
        return request("/admin/online");
    }
    function adminChatSend(toUserId, content) {
        return post("/admin/chat/send", {
            toUserId,
            content
        });
    }
    function adminChatInbox() {
        return request("/admin/chat/inbox");
    }
    function adminChatBroadcast(content) {
        return post("/admin/chat/broadcast", {
            content
        });
    }
    function guideAuthSync(token) {
        var tk = token || getToken();
        function doSync(retried) {
            return fetchApi("/guide/auth/sync", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "ngrok-skip-browser-warning": "1",
                    Authorization: tk ? "Bearer " + tk : ""
                },
                body: JSON.stringify({
                    token: tk
                })
            }).then(function(res) {
                return res.json().catch(function() {
                    return null;
                }).then(function(data) {
                    if (!res.ok) {
                        var err = new Error(errorText(data && data.detail) || "请求失败 " + res.status);
                        err.status = res.status;
                        err.data = data;
                        throw err;
                    }
                    return data;
                });
            }).catch(function(err) {
                if (err && err.status === 401 && !retried && getCredentials()) {
                    return loginWithCredentials().then(function(newToken) {
                        tk = newToken;
                        return doSync(true);
                    }, function(loginErr) {
                        throw loginErr || err;
                    });
                }
                throw err;
            });
        }
        return doSync(false);
    }
    function guideChat(message, source, opts) {
        var token = getToken();
        var body = {
            message
        };
        if (source) body.source = source;
        if (opts && opts.mode) body.mode = opts.mode;
        if (opts && opts.refDoc) body.ref_doc = opts.refDoc;
        return fetchApi("/guide/chat", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "ngrok-skip-browser-warning": "1",
                Authorization: token ? "Bearer " + token : ""
            },
            body: JSON.stringify(body)
        }).then(function(res) {
            return res.json().catch(function() {
                return null;
            }).then(function(data) {
                if (!res.ok) {
                    var err = new Error(data && data.detail || "请求失败 " + res.status);
                    err.status = res.status;
                    err.data = data;
                    err.retryAfter = parseInt(res.headers.get("retry-after") || "0", 10) || 0;
                    throw err;
                }
                return data;
            });
        });
    }
    function guideChatStream(message, onEvent, source, opts) {
        var token = getToken();
        var body = {
            message
        };
        if (source) body.source = source;
        if (opts && opts.mode) body.mode = opts.mode;
        if (opts && opts.refDoc) body.ref_doc = opts.refDoc;
        return fetchApiRaw("/guide/chat/stream", {
            method: "POST",
            cache: "no-store",
            headers: {
                "Content-Type": "application/json",
                Accept: "text/event-stream",
                "ngrok-skip-browser-warning": "1",
                Authorization: token ? "Bearer " + token : ""
            },
            body: JSON.stringify(body)
        }).then(function(res) {
            if (!res.ok) {
                return res.json().catch(function() {
                    return null;
                }).then(function(data) {
                    var err = new Error(errorText(data && data.detail) || "请求失败 " + res.status);
                    err.status = res.status;
                    err.data = data;
                    err.retryAfter = parseInt(res.headers.get("retry-after") || "0", 10) || 0;
                    throw err;
                });
            }
            if (!res.body || typeof res.body.getReader !== "function") {
                var noStream = new Error("当前环境不支持流式读取");
                noStream.noStream = true;
                throw noStream;
            }
            var reader = res.body.getReader();
            var decoder = new TextDecoder("utf-8");
            var buf = "";
            function parseFrame(frame) {
                var payload = "";
                frame.split("\n").forEach(function(line) {
                    var l = line.replace(/\r$/, "");
                    if (l.indexOf("data:") === 0) payload += l.slice(5).trim();
                });
                if (!payload) return;
                var ev;
                try {
                    ev = JSON.parse(payload);
                } catch (e) {
                    return;
                }
                if (onEvent) onEvent(ev);
            }
            function drain() {
                var frames = buf.split(/\r?\n\r?\n/);
                buf = frames.pop();
                frames.forEach(parseFrame);
            }
            function pump() {
                return reader.read().then(function(r) {
                    if (r.done) {
                        buf += decoder.decode();
                        if (buf.trim()) parseFrame(buf);
                        return;
                    }
                    buf += decoder.decode(r.value, {
                        stream: true
                    });
                    drain();
                    return pump();
                });
            }
            return pump();
        });
    }
    function guideSession() {
        return request("/guide/session");
    }
    function guideStatus() {
        return request("/guide/status");
    }
    function guideHumanInbox() {
        return request("/guide/human/inbox");
    }
    function guideHumanSessions(status) {
        var s = status || "active";
        return request("/guide/human/sessions?status=" + encodeURIComponent(s));
    }
    function guideHumanJoin(sessionId) {
        return post("/guide/human/join", {
            sessionId
        });
    }
    function guideHumanAccept(sessionId) {
        return post("/guide/human/accept", {
            sessionId
        });
    }
    function guideHumanReply(sessionId, content) {
        return post("/guide/human/reply", {
            sessionId,
            content
        });
    }
    function guideHumanSession(sessionId) {
        return request("/guide/human/session/" + encodeURIComponent(sessionId));
    }
    function guideHumanAgents() {
        return request("/guide/human/agents");
    }
    function guideHumanAgentAdd(userId) {
        return post("/guide/human/agents", {
            userId
        });
    }
    function guideHumanAgentRemove(userId) {
        return request("/guide/human/agents/" + encodeURIComponent(userId), {
            method: "DELETE"
        });
    }
    function guideSessionClose(sessionId) {
        var body = {};
        if (sessionId) body.sessionId = sessionId;
        return post("/guide/session/close", body);
    }
    function guideHumanClose(sessionId) {
        return post("/guide/human/close", {
            sessionId
        });
    }
    function guideHumanOfflineResolve(token) {
        return post("/guide/human/offline-resolve", {
            token
        });
    }
    // 申诉接口专用：直接返回后端 JSON，失败时 reject（调用方靠 err.status 区分 401/400）
    // 这里不能再包一层 {ok,status,json}，否则 appeal.html 拿不到 appealToken，且错误会被吞掉
    function authFetch(path, token, options) {
        options = options || {};
        options.headers = options.headers || {};
        options.headers["Content-Type"] = "application/json";
        options.headers["ngrok-skip-browser-warning"] = "1";
        if (token) options.headers["Authorization"] = "Bearer " + token;
        var reqOpts = {
            method: options.method || "GET",
            headers: options.headers
        };
        if (options.body) reqOpts.body = options.body;
        return request(path, reqOpts);
    }
    function appealLogin(username, password) {
        return authFetch("/guide/appeal", null, {
            method: "POST",
            body: JSON.stringify({
                username,
                password
            })
        });
    }
    function appealSession(token) {
        return authFetch("/guide/appeal/session", token, {
            method: "GET"
        });
    }
    function appealReply(token, content) {
        return authFetch("/guide/appeal/reply", token, {
            method: "POST",
            body: JSON.stringify({
                content
            })
        });
    }
    function userType() {
        var token = getToken();
        return fetchApi("/auth/user-type", {
            headers: {
                "ngrok-skip-browser-warning": "1",
                Authorization: token ? "Bearer " + token : ""
            }
        }).then(function(res) {
            if (!res.ok) {
                var err = new Error("请求失败 " + res.status);
                err.status = res.status;
                throw err;
            }
            return res.text().then(function(t) {
                t = (t || "").trim();
                if (t.charAt(0) === "{" || t.charAt(0) === "[") {
                    try {
                        var obj = JSON.parse(t);
                        if (obj && typeof obj === "object") {
                            var v = obj.userType || obj.user_type || obj.type || obj.permission || obj.role;
                            if (v) return String(v).trim();
                        }
                    } catch (e) {}
                }
                return t;
            });
        });
    }
    function saveUserInfo(user) {}
    function currentUser() {
        return me();
    }
    function currentUsername() {
        return currentUser().then(function(user) {
            if (user && user.username) return user.username;
            var token = getToken();
            if (token) {
                var parts = token.split("-");
                if (parts.length >= 2 && (parts[0] === "ZC" || parts[0] === "UR")) {
                    return parts[1];
                }
            }
            return "";
        }).catch(function() {
            return "";
        });
    }
    function isVip(user) {
        if (!user) return false;
        if (user.is_vip === true || user.is_vip === 1 || user.is_vip === "1" || user.is_vip === "true") return true;
        var role = String(user.role || user.user_type || user.type || "").toLowerCase();
        return role === "zc" || role === "admin" || role === "vip" || role === "vip用户" || role === "isztg" || role === "ztg";
    }
    function loginEmailStart(body) {
        return post("/auth/login/email/start", body || {});
    }
    function loginFactor(body) {
        return post("/auth/login/factor", body || {});
    }
    function passkeyLoginStart(body) {
        return post("/auth/login/passkey/start", body || {});
    }
    function passkeyLoginFinish(body) {
        return post("/auth/login/passkey/finish", body || {});
    }
    function securityOverview() {
        return request("/auth/security");
    }
    function securityPolicy(body) {
        return post("/auth/security/policy", body || {});
    }
    function totpSetup() {
        return post("/auth/security/totp/setup", {});
    }
    function totpEnable(code) {
        return post("/auth/security/totp/enable", {
            code
        });
    }
    function totpDisable(body) {
        return post("/auth/security/totp/disable", body || {});
    }
    function regenerateRecoveryCodes(body) {
        return post("/auth/security/recovery-codes", body || {});
    }
    function passkeySetup() {
        return post("/auth/security/passkey/setup", {});
    }
    function passkeyEnable(body) {
        return post("/auth/security/passkey/enable", body || {});
    }
    function passkeyDelete(body) {
        return post("/auth/security/passkey/delete", body || {});
    }
    function rcFiles() {
        return request("/rc/files");
    }
    function rcRevealRecoveryKey(fileId, password) {
        return post("/rc/files/" + encodeURIComponent(fileId) + "/recovery-key", {
            password
        });
    }
    function rcDeleteFile(fileId) {
        return request("/rc/files/" + encodeURIComponent(fileId), {
            method: "DELETE"
        });
    }
    function rcMyKeys() {
        return request("/rc/keys/mine");
    }
    function afdianSelfCheck() {
        return post("/afdian/self-check", {});
    }
    function rcSerialIssue(label) {
        return post("/rc/serial", {
            label: label == null ? "" : String(label)
        });
    }
    function rcSerialMine() {
        return request("/rc/serial/mine");
    }
    function rcSerialRevoke(serialId) {
        return request("/rc/serial/mine/" + encodeURIComponent(serialId), {
            method: "DELETE"
        });
    }
    function rcTokensMine() {
        return request("/rc/tokens/mine");
    }
    function rcTokenRevoke(tokenId) {
        return request("/rc/tokens/mine/" + encodeURIComponent(tokenId), {
            method: "DELETE"
        });
    }
    function rcuList() {
        return request("/updates");
    }
    function rcuRevokedList() {
        return request("/updates/revoked");
    }
    function rcuPublish(file, meta, opts) {
        meta = meta || {};
        return uploadChunked(file, "updates", opts).then(function(up) {
            var fd = new FormData;
            fd.append("uploadId", up.uploadId);
            fd.append("version", meta.version == null ? "" : String(meta.version));
            fd.append("sha256", meta.sha256 ? String(meta.sha256).toUpperCase() : up.sha256);
            fd.append("size", String(up.size));
            fd.append("channel", meta.channel || "stable");
            if (meta.isLts) fd.append("isLts", "true");
            if (meta.isDelta) fd.append("isDelta", "true");
            if (meta.baseVersion) fd.append("baseVersion", String(meta.baseVersion));
            if (meta.allowDowngrade) fd.append("allowDowngrade", "true");
            return request("/updates", {
                method: "POST",
                body: fd
            });
        });
    }
    function rcuRevokeAdd(payload) {
        return post("/updates/revoked", payload);
    }
    function rcuRevokeRemove(version) {
        return request("/updates/revoked/" + encodeURIComponent(version), {
            method: "DELETE"
        });
    }
    function rcuDownload(version) {
        var token = getToken();
        return fetchApi("/updates/" + encodeURIComponent(version) + "/download", {
            headers: {
                "ngrok-skip-browser-warning": "1",
                Authorization: token ? "Bearer " + token : ""
            }
        }).then(function(res) {
            if (!res.ok) {
                var e = new Error("下载失败 " + res.status);
                e.status = res.status;
                throw e;
            }
            var name = version + ".rcu";
            var cd = null;
            try {
                cd = res.headers.get("Content-Disposition") || res.headers.get("content-disposition");
            } catch (_e) {}
            if (cd) {
                var m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd);
                if (m && m[1]) {
                    try {
                        name = decodeURIComponent(m[1]);
                    } catch (_e2) {
                        name = m[1];
                    }
                }
            }
            return res.blob().then(function(blob) {
                return {
                    blob,
                    name
                };
            });
        }).then(function(out) {
            var url = URL.createObjectURL(out.blob);
            var a = document.createElement("a");
            a.href = url;
            a.download = out.name;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(function() {
                URL.revokeObjectURL(url);
            }, 1e3);
        });
    }
    function pentestApply(reason) {
        return post("/pentest/apply", {
            reason: reason == null ? "" : String(reason)
        });
    }
    function pentestMy() {
        return request("/pentest/my");
    }
    function pentestUpdateMyTask(taskId, opts) {
        var o = opts || {};
        var body = {};
        if (o.status != null) body.status = o.status;
        if (o.note != null) body.note = String(o.note);
        return request("/pentest/my/tasks/" + encodeURIComponent(taskId), {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(body)
        });
    }
    function pentestRevoke(reason) {
        return post("/pentest/revoke", {
            reason: reason == null ? "" : String(reason)
        });
    }
    function pentestReset() {
        return post("/pentest/reset", {});
    }
    function adminPentest() {
        return request("/admin/pentest");
    }
    function adminPentestAssign(applicantUserId, reason, note) {
        return post("/admin/pentest/assign", {
            applicantUserId: Number(applicantUserId),
            reason: reason == null ? "" : String(reason),
            note: note == null ? "" : String(note)
        });
    }
    function adminPentestApprove(applicationId, note) {
        return post("/admin/pentest/applications/" + encodeURIComponent(applicationId) + "/approve", {
            note: note == null ? "" : String(note)
        });
    }
    function adminPentestReject(applicationId, note) {
        return post("/admin/pentest/applications/" + encodeURIComponent(applicationId) + "/reject", {
            note: note == null ? "" : String(note)
        });
    }
    function adminPentestReset(code) {
        return post("/admin/pentest/" + encodeURIComponent(code) + "/reset", {});
    }
    function adminPentestRevoke(code, reason) {
        return post("/admin/pentest/" + encodeURIComponent(code) + "/revoke", {
            reason: reason == null ? "" : String(reason)
        });
    }
    function adminPentestTaskAdd(code, title, detail) {
        return post("/admin/pentest/" + encodeURIComponent(code) + "/tasks", {
            title: String(title == null ? "" : title),
            detail: detail == null ? "" : String(detail)
        });
    }
    function adminPentestTaskUpdate(code, taskId, opts) {
        var o = opts || {};
        var body = {};
        if (o.status != null) body.status = o.status;
        if (o.note != null) body.note = String(o.note);
        return request("/admin/pentest/" + encodeURIComponent(code) + "/tasks/" + encodeURIComponent(taskId), {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(body)
        });
    }
    function adminPentestTaskDelete(code, taskId) {
        return request("/admin/pentest/" + encodeURIComponent(code) + "/tasks/" + encodeURIComponent(taskId), {
            method: "DELETE"
        });
    }
    function rcBugs() {
        return request("/rc/bugs");
    }
    function rcSubmitBug(payload) {
        return post("/rc/bugs", payload);
    }
    function adminRcBugs() {
        return request("/admin/rc/bugs");
    }
    function adminRcBugStatus(bugId, opts) {
        var o = opts || {};
        var body = {};
        [ "status", "note", "appearedVersion", "fixedVersion" ].forEach(function(k) {
            var v = o[k];
            if (v != null && String(v).trim() !== "") body[k] = String(v).trim();
        });
        return request("/admin/rc/bugs/" + bugId, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(body)
        });
    }
    function adminAfdianPurchases() {
        return request("/admin/afdian/purchases");
    }
    function adminAfdianReconcile(opts) {
        var o = opts || {};
        var body = {};
        if (o.outTradeNo != null && String(o.outTradeNo).trim() !== "") body.outTradeNo = String(o.outTradeNo).trim();
        if (o.pages != null && String(o.pages).trim() !== "") body.pages = Number(o.pages);
        return post("/admin/afdian/reconcile", body);
    }
    var BACKROOMS_PREFIX = {
        level: "/backrooms/levels",
        entity: "/backrooms/entities",
        object: "/backrooms/objects",
        phenomenon: "/backrooms/phenomena"
    };
    function backroomsPrefix(type) {
        return BACKROOMS_PREFIX[type] || BACKROOMS_PREFIX.level;
    }
    function backroomsList() {
        return request("/backrooms/levels");
    }
    function backroomsView(id) {
        return request("/backrooms/levels/" + encodeURIComponent(id));
    }
    function backroomsTypeList(type) {
        return request(backroomsPrefix(type));
    }
    var VISITOR_KEY = "ziyit_visitor_id";
    function getVisitorId() {
        try {
            var v = localStorage.getItem(VISITOR_KEY);
            if (!v || !/^[0-9A-Za-z_-]{8,64}$/.test(v)) {
                v = "";
                if (window.crypto && crypto.getRandomValues) {
                    var a = new Uint8Array(8);
                    crypto.getRandomValues(a);
                    for (var i = 0; i < a.length; i++) v += ("0" + a[i].toString(16)).slice(-2);
                }
                if (!v) v = (Date.now().toString(36) + Math.random().toString(36).slice(2)).slice(0, 24);
                localStorage.setItem(VISITOR_KEY, v);
            }
            return v;
        } catch (e) {
            return "";
        }
    }
    function backroomsTypeHot(type, limit) {
        var q = limit ? "?limit=" + encodeURIComponent(limit) : "";
        return request("/backrooms/hot/" + encodeURIComponent(type) + q);
    }
    function backroomsHotRender(opts) {
        var o = opts || {};
        var type = o.type || "level";
        var el = typeof o.container === "string" ? document.getElementById(o.container) : o.container;
        if (!el) return;
        var onOpen = o.onOpen || function(id) {
            if (window.ZIYIT_API && ZIYIT_API.backroomsTypeOpen) ZIYIT_API.backroomsTypeOpen(type, id);
        };
        function esc(s) {
            return String(s == null ? "" : s).replace(/[&<>"']/g, function(c) {
                return {
                    "&": "&amp;",
                    "<": "&lt;",
                    ">": "&gt;",
                    '"': "&quot;",
                    "'": "&#39;"
                }[c];
            });
        }
        function col(title, list, showVisitors) {
            var body = list && list.length ? list.map(function(it) {
                var n = showVisitors ? (Number(it.visitors) || 0) + " 人 / " + (Number(it.views) || 0) + " 次" : (Number(it.views) || 0) + " 次";
                return '<li><a href="javascript:void(0)" data-hot-open="' + esc(it.id) + '">' + esc(it.id) + "</a>" + (it.name ? " - “" + esc(it.name) + "”" : "") + '<span class="br-hot-num">' + n + "</span></li>";
            }).join("") : '<li class="br-hot-empty">暂无数据</li>';
            return '<div class="br-hot-col"><h5>' + title + "</h5><ol>" + body + "</ol></div>";
        }
        function shell(inner) {
            return '<h4><span>访问量榜单<span class="import"><span style="white-space: pre-wrap;">&#32;</span></span></span></h4>' + '<div class="br-hot-lists">' + inner + "</div>";
        }
        el.innerHTML = shell('<div class="br-hot-col"><h5>加载中…</h5></div>');
        el.addEventListener("click", function(e) {
            var a = e.target && e.target.closest ? e.target.closest("a[data-hot-open]") : null;
            if (!a) return;
            e.preventDefault();
            onOpen(a.getAttribute("data-hot-open"));
        });
        return backroomsTypeHot(type, 3).then(function(d) {
            d = d || {};
            el.innerHTML = shell(col("访问人数 Top 3", d.byVisitors, true) + col("访问次数 Top 3", d.byViews, false) + col("综合 Top 3", d.byOverall, true));
        }).catch(function() {
            el.innerHTML = shell('<div class="br-hot-col"><h5>加载失败</h5></div>');
        });
    }
    function backroomsTypeMeta(type, id) {
        return request(backroomsPrefix(type) + "/" + encodeURIComponent(id) + "/meta");
    }
    function backroomsTypeView(type, id) {
        return request(backroomsPrefix(type) + "/" + encodeURIComponent(id));
    }
    function backroomsTypeSubmit(type, docId, name, file, opts) {
        opts = opts || {};
        return uploadChunked(file, "backrooms", {
            sha256: opts.sha256,
            fileName: opts.fileName || file.name
        }).then(function(up) {
            var fd = new FormData;
            fd.append(type === "level" ? "levelId" : "docId", docId);
            fd.append("name", name);
            fd.append("uploadId", up.uploadId);
            return request(backroomsPrefix(type), {
                method: "POST",
                body: fd
            });
        });
    }
    function backroomsTypeUpdate(type, docId, name, file, opts) {
        opts = opts || {};
        return uploadChunked(file, "backrooms", {
            sha256: opts.sha256,
            fileName: opts.fileName || file.name
        }).then(function(up) {
            var fd = new FormData;
            if (name) fd.append("name", name);
            fd.append("uploadId", up.uploadId);
            return request(backroomsPrefix(type) + "/" + encodeURIComponent(docId), {
                method: "PUT",
                body: fd
            });
        });
    }
    function backroomsTypeDelete(type, docId) {
        return request(backroomsPrefix(type) + "/" + encodeURIComponent(docId), {
            method: "DELETE"
        });
    }
    function backroomsTypeRewrite(type, docId) {
        return request(backroomsPrefix(type) + "/" + encodeURIComponent(docId) + "/rewrite", {
            method: "PUT",
            headers: {
                "Content-Type": "application/json"
            },
            body: "{}"
        });
    }
    function backroomsTypeAdminDelete(type, docId) {
        return request(backroomsPrefix(type) + "/" + encodeURIComponent(docId) + "/admin", {
            method: "DELETE"
        });
    }
    function backroomsTypeOpen(type, id) {
        var token = getToken();
        return fetchApi(backroomsPrefix(type) + "/" + encodeURIComponent(id), {
            headers: {
                "ngrok-skip-browser-warning": "1",
                "X-Ziyit-Visitor": getVisitorId(),
                Authorization: token ? "Bearer " + token : ""
            }
        }).then(function(res) {
            if (!res.ok) {
                var err = new Error("请求失败 " + res.status);
                err.status = res.status;
                throw err;
            }
            return res.text();
        }).then(function(html) {
            var blob = new Blob([ html ], {
                type: "text/html;charset=utf-8"
            });
            var url = URL.createObjectURL(blob);
            window.open(url, "_blank");
            setTimeout(function() {
                URL.revokeObjectURL(url);
            }, 6e4);
        });
    }
    function backroomsSubmit(levelId, name, file) {
        var fd = new FormData;
        fd.append("levelId", levelId);
        fd.append("name", name);
        fd.append("file", file);
        return request("/backrooms/levels", {
            method: "POST",
            body: fd
        });
    }
    function backroomsUpdate(levelId, name, file) {
        var fd = new FormData;
        if (name) fd.append("name", name);
        fd.append("file", file);
        return request("/backrooms/levels/" + encodeURIComponent(levelId), {
            method: "PUT",
            body: fd
        });
    }
    function backroomsDelete(levelId) {
        return request("/backrooms/levels/" + encodeURIComponent(levelId), {
            method: "DELETE"
        });
    }
    function backroomsAdminDelete(levelId) {
        return request("/backrooms/levels/" + encodeURIComponent(levelId) + "/admin", {
            method: "DELETE"
        });
    }
    function backroomsRewrite(levelId) {
        return request("/backrooms/levels/" + encodeURIComponent(levelId) + "/rewrite", {
            method: "PUT",
            headers: {
                "Content-Type": "application/json"
            },
            body: "{}"
        });
    }
    function backroomsAiReview(levelId, action, reply, submitAdvanced) {
        return post("/backrooms/review/ai", {
            levelId,
            action,
            reply: reply || "",
            submitAdvanced: !!submitAdvanced
        });
    }
    function backroomsAdvancedReview(levelId, action, reason) {
        return post("/backrooms/review/advanced", {
            levelId,
            action,
            reason: reason || ""
        });
    }
    var BACKROOMS_STANDARD = {
        level: {
            rel: "normal-levels/slyq.md",
            name: "层级审核标准.md"
        },
        entity: {
            rel: "entities/slyq.md",
            name: "实体审核标准.md"
        },
        object: {
            rel: "objects/slyq.md",
            name: "物品审核标准.md"
        },
        phenomenon: {
            rel: "normal-levels/slyq.md",
            name: "现象审核标准.md"
        }
    };
    function backroomsStandardConfig(type) {
        return BACKROOMS_STANDARD[type] || BACKROOMS_STANDARD.level;
    }
    function backroomsStandardUrl(type) {
        var cfg = backroomsStandardConfig(type);
        try {
            return new URL(cfg.rel, document.baseURI).href;
        } catch (e) {
            return cfg.rel;
        }
    }
    function backroomsLoadStandard(type) {
        return fetch(backroomsStandardUrl(type), {
            cache: "no-store"
        }).then(function(r) {
            if (!r.ok) {
                var e = new Error("标准文件不存在 " + r.status);
                e.status = r.status;
                throw e;
            }
            return r.text();
        });
    }
    function backroomsDownloadStandard(type) {
        var cfg = backroomsStandardConfig(type);
        return backroomsLoadStandard(type).then(function(text) {
            var blob = new Blob([ text ], {
                type: "text/markdown;charset=utf-8"
            });
            var a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = cfg.name;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(function() {
                URL.revokeObjectURL(a.href);
            }, 1e3);
        });
    }
    function backroomsBase() {
        return currentBase();
    }
    function backroomsOpenLevel(id) {
        var token = getToken();
        return fetchApi("/backrooms/levels/" + encodeURIComponent(id), {
            headers: {
                "ngrok-skip-browser-warning": "1",
                Authorization: token ? "Bearer " + token : ""
            }
        }).then(function(res) {
            if (!res.ok) {
                var err = new Error("请求失败 " + res.status);
                err.status = res.status;
                throw err;
            }
            return res.text();
        }).then(function(html) {
            var blob = new Blob([ html ], {
                type: "text/html;charset=utf-8"
            });
            var url = URL.createObjectURL(blob);
            window.open(url, "_blank");
            setTimeout(function() {
                URL.revokeObjectURL(url);
            }, 6e4);
        });
    }
    var HEARTBEAT_MS = 6e4;
    var heartbeatTimer = null;
    function startHeartbeat() {
        if (heartbeatTimer || typeof setInterval === "undefined") return;
        heartbeatTimer = setInterval(function() {
            if (document.hidden) return;
            if (enrollToken) return;
            if (!getToken()) return;
            request("/auth/me").catch(function() {});
        }, HEARTBEAT_MS);
    }
    if (typeof document !== "undefined") {
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", startHeartbeat);
        } else {
            startHeartbeat();
        }
    }
    function _prEsc(s) {
        return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    function _prFmt(n) {
        if (n == null || n === "") return "-";
        var v = Number(n);
        if (isNaN(v)) return _prEsc(n);
        if (Math.abs(v - Math.round(v)) < 1e-9) return String(Math.round(v));
        return String(Math.round(v * 100) / 100);
    }
    function _prTier(k) {
        if (k === "phantom") return "纯 Phantom";
        if (k === "pow") return "纯 PoW";
        return "Phantom + PoW";
    }
    function _prRow(label, path, note, price) {
        return '<div style="display:flex;align-items:baseline;gap:10px;padding:7px 0;border-bottom:1px dashed var(--ziyit-border);font-size:13px;">' + '<span style="flex:1;min-width:0;color:var(--ziyit-text-primary);">' + _prEsc(label) + (path ? ' <span style="font-size:12px;color:var(--ziyit-text-secondary);font-family:Consolas,monospace;">' + _prEsc(path) + "</span>" : "") + (note ? ' <span style="color:var(--ziyit-text-secondary);">（' + _prEsc(note) + "）</span>" : "") + "</span>" + '<span style="white-space:nowrap;color:var(--ziyit-primary);font-weight:600;">' + _prFmt(price) + " 点</span>" + "</div>";
    }
    function pricingHtml(pricing) {
        if (!pricing) return "";
        var perReq = pricing.mode === "per_request";
        var prices = pricing.verifyPlan && pricing.verifyPlan.prices || pricing.per_verification || {};
        var tiers = [ "phantom", "pow", "both" ].map(function(k) {
            return {
                label: _prTier(k),
                v: prices[k]
            };
        }).filter(function(t) {
            return t.v != null && t.v !== "" && !isNaN(Number(t.v));
        });
        var estLine = "—";
        var tierLine = "";
        if (tiers.length) {
            var vals = tiers.map(function(t) {
                return Number(t.v);
            });
            var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
            estLine = (lo === hi ? _prFmt(lo) : _prFmt(lo) + " ~ " + _prFmt(hi)) + " 点";
            tierLine = tiers.map(function(t) {
                return _prEsc(t.label) + " " + _prFmt(t.v) + " 点";
            }).join(" ｜ ");
        }
        var vip = pricing.vip || {};
        var vipLine = "";
        if (vip.mode === "free") vipLine = "VIP 用户免费"; else if (vip.mode === "discount") vipLine = "VIP 用户按 " + _prFmt(Number(vip.discount) * 10) + " 折收取";
        var rows = "";
        var pr = pricing.per_request || {};
        if (perReq) {
            if (pr.all_requests) {
                rows += _prRow("所有请求（统一价）", "", "", pr.all_price);
            } else {
                var labels = pricing.endpointLabels || {};
                var eps = pr.endpoints || {};
                Object.keys(labels).forEach(function(p) {
                    var it = eps[p];
                    if (it && it.charge) rows += _prRow(labels[p], p, "", it.price);
                });
            }
            var vr = pr.verify || {};
            var vlabels = pricing.verifyEndpointLabels || {};
            var vname = (vlabels["/verify"] || "/verify") + " / " + (vlabels["/pow/verify"] || "/pow/verify");
            if (vr.mode === "flat") {
                rows += _prRow(vname, "", "固定价", vr.flat);
            } else {
                var c = vr.complexity || {};
                rows += _prRow(vname, "", "纯 Phantom", c.phantom);
                rows += _prRow(vname, "", "纯 PoW", c.pow);
                rows += _prRow(vname, "", "Phantom + PoW", c.both);
            }
        } else {
            rows = '<div style="padding:7px 0;font-size:13px;color:var(--ziyit-text-secondary);line-height:1.8;">' + "当前为「按单次验证」口径：整条验证链路只按上面三档中的<b>一档</b>收取，不逐步计费。</div>";
        }
        var inj = pricing.injection || {};
        var injLine = "";
        if (inj.tokensPerPoint != null || inj.pointsPerKeyword != null) {
            var seg = [];
            if (inj.tokensPerPoint != null) seg.push(_prFmt(inj.tokensPerPoint) + " Token = 1 点");
            if (inj.pointsPerKeyword != null) seg.push("命中关键词 " + _prFmt(inj.pointsPerKeyword) + " 点 / 个");
            injLine = '<div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--ziyit-border);' + 'font-size:13px;color:var(--ziyit-text-secondary);line-height:1.8;">' + "澄镜防注入检测（<b>扣同一份点数</b>）：" + _prEsc(seg.join("，")) + "。" + "流水记为「防注入检测消耗」，余额与充值见本页。</div>";
        }
        return '<div style="border:1px solid var(--ziyit-border);border-radius:10px;padding:16px;background:var(--ziyit-bg);">' + '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">' + '<span style="font-size:15px;font-weight:600;color:var(--ziyit-text-primary);">当前定价</span>' + '<span style="font-size:12px;padding:2px 10px;border-radius:10px;background:var(--ziyit-primary);color:#ffffff;">' + (perReq ? "按请求计费" : "按单次验证") + "</span></div>" + '<div style="margin-top:10px;font-size:14px;color:var(--ziyit-text-primary);">大约一次人机验证：' + '<b style="color:var(--ziyit-primary);font-size:16px;">' + estLine + "</b></div>" + (tierLine ? '<div style="margin-top:6px;font-size:13px;color:var(--ziyit-text-secondary);">' + tierLine + "</div>" : "") + (vipLine ? '<div style="margin-top:6px;font-size:13px;color:var(--ziyit-text-secondary);">' + _prEsc(vipLine) + "</div>" : "") + '<details style="margin-top:10px;">' + '<summary style="cursor:pointer;font-size:13px;color:var(--ziyit-primary);">价格详情（每个步骤多少点）</summary>' + '<div style="margin-top:8px;">' + rows + "</div></details>" + injLine + '<div style="margin-top:10px;font-size:12px;color:var(--ziyit-text-secondary);">价格由管理员在后台配置，此处仅展示当前口径；实际扣点按真实发生的动作结算。</div>' + "</div>";
    }
    function injectionDetect(text, apiKey) {
        return fetchApi("/injection/detect", {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "ngrok-skip-browser-warning": "1",
                "api-key": String(apiKey == null ? "" : apiKey)
            },
            body: JSON.stringify({
                text: String(text == null ? "" : text)
            })
        }).then(function(res) {
            return res.json().catch(function() {
                return null;
            }).then(function(data) {
                if (!res.ok) {
                    var detail = data && data.detail;
                    var err = new Error(errorText(detail) || "请求失败 " + res.status);
                    err.status = res.status;
                    err.data = data;
                    err.detail = detail;
                    err.reason = detail && typeof detail === "object" ? detail.reason : "";
                    throw err;
                }
                return data;
            });
        });
    }
    function injectionModels() {
        return request("/injection/models");
    }
    function injectionPricing() {
        return request("/injection/pricing");
    }
    function injectionUsage(opts) {
        var o = opts || {};
        var qs = [];
        if (o.limit != null) qs.push("limit=" + encodeURIComponent(o.limit));
        if (o.start) qs.push("start=" + encodeURIComponent(o.start));
        if (o.end) qs.push("end=" + encodeURIComponent(o.end));
        return request("/injection/usage" + (qs.length ? "?" + qs.join("&") : ""));
    }
    function adminInjectionReport(opts) {
        var o = opts || {};
        var qs = [];
        if (o.limit != null) qs.push("limit=" + encodeURIComponent(o.limit));
        if (o.start) qs.push("start=" + encodeURIComponent(o.start));
        if (o.end) qs.push("end=" + encodeURIComponent(o.end));
        if (o.userId != null && o.userId !== "") qs.push("user_id=" + encodeURIComponent(o.userId));
        if (o.source) qs.push("source=" + encodeURIComponent(o.source));
        return request("/admin/injection/report" + (qs.length ? "?" + qs.join("&") : ""));
    }
    function adminInjectionPricing() {
        return request("/admin/injection/pricing");
    }
    function adminInjectionSavePricing(body) {
        return put("/admin/injection/pricing", body || {});
    }
    function adminInjectionModel() {
        return request("/admin/injection/model");
    }
    function adminInjectionSetModel(version) {
        return put("/admin/injection/model", {
            version: version || ""
        });
    }
    // 扣除点数价格（AI 上下文存储按字节计费，Lv.3+ 可改）
    function adminContextBillingGet() {
        return request("/admin/context/billing");
    }
    function adminContextBillingSave(bytesPerPoint) {
        return put("/admin/context/billing", {
            bytesPerPoint: bytesPerPoint
        });
    }
    function adminContextBillingReset() {
        return request("/admin/context/billing/reset", {
            method: "POST"
        });
    }
    function guideInjectionUsage(opts) {
        var o = opts || {};
        var qs = [];
        if (o.limit != null) qs.push("limit=" + encodeURIComponent(o.limit));
        if (o.start) qs.push("start=" + encodeURIComponent(o.start));
        if (o.end) qs.push("end=" + encodeURIComponent(o.end));
        return request("/guide/injection/usage" + (qs.length ? "?" + qs.join("&") : ""));
    }
    function knowledgeEntries(opts) {
        var o = opts || {};
        var qs = [];
        if (o.level != null && o.level !== "") qs.push("level=" + encodeURIComponent(o.level));
        if (o.q) qs.push("q=" + encodeURIComponent(o.q));
        return request("/admin/knowledge/entries" + (qs.length ? "?" + qs.join("&") : ""));
    }
    function knowledgeEntry(key) {
        return request("/admin/knowledge/entry?key=" + encodeURIComponent(key));
    }
    function knowledgeDoc() {
        return request("/admin/knowledge/doc");
    }
    function knowledgePreview(level, q) {
        var qs = [ "level=" + encodeURIComponent(level == null ? 0 : level) ];
        if (q) qs.push("q=" + encodeURIComponent(q));
        return request("/admin/knowledge/preview?" + qs.join("&"));
    }
    function knowledgeSearch(q, level) {
        var qs = [ "q=" + encodeURIComponent(q) ];
        if (level != null && level !== "") qs.push("level=" + encodeURIComponent(level));
        return request("/admin/knowledge/search?" + qs.join("&"));
    }
    function knowledgeUpsert(body) {
        return put("/admin/knowledge/entry", body || {});
    }
    function knowledgeDelete(key) {
        return request("/admin/knowledge/entry?key=" + encodeURIComponent(key), {
            method: "DELETE"
        });
    }
    function knowledgeReset(body) {
        return post("/admin/knowledge/reset", body || {});
    }
    window.ZIYIT_API = {
        showBlockedBanner,
        BASE: "",
        backendReady,
        resolveBase,
        base: currentBase,
        getBases,
        xss: typeof XssGuard !== "undefined" ? XssGuard : null,
        getToken,
        setToken,
        clearToken,
        getRememberToken,
        setRememberToken,
        clearRememberToken,
        setCredentials,
        getCredentials,
        clearCredentials,
        isBackendUrl,
        imageBlobUrl,
        applyImage,
        request,
        login,
        register,
        me,
        currentUser,
        currentUsername,
        saveUserInfo,
        updateUsername,
        updateProfile,
        updatePassword,
        updateEmail,
        updateAvatar,
        getMods,
        getDlc,
        myDlc,
        getFreeMods,
        pointsBalance,
        pointsLedger,
        pointsUsage,
        adminPointsUsage,
        pointsPurchase,
        pointsPricing,
        adminPointsSettings,
        adminSavePointsSettings,
        adminGiftPoints,
        adminGiftRecords,
        notifications,
        readNotifications,
        pricingHtml,
        injectionDetect,
        injectionModels,
        injectionPricing,
        injectionUsage,
        adminInjectionReport,
        adminInjectionPricing,
        adminInjectionSavePricing,
        adminInjectionModel,
        adminInjectionSetModel,
        adminContextBillingGet,
        adminContextBillingSave,
        adminContextBillingReset,
        guideInjectionUsage,
        knowledgeEntries,
        knowledgeEntry,
        knowledgeDoc,
        knowledgePreview,
        knowledgeSearch,
        knowledgeUpsert,
        knowledgeDelete,
        knowledgeReset,
        submitMod,
        myMods,
        uploadMod,
        sha256Hex,
        uploadChunked,
        uploadAbort,
        sendVerifyEmail,
        downloadMod,
        downloadVirus,
        virusLibrary,
        adminVirusList,
        initVirusUpload,
        putVirusChunk,
        completeVirusUpload,
        commitVirus,
        adminDeleteVirus,
        requestDeletion,
        cancelDeletion,
        logout,
        getIpLocation,
        formatIpLocation,
        getIpStatus,
        banIp,
        unbanIp,
        deleteLoginHistory,
        adminBanIp,
        adminUnbanIp,
        adminListIpBans,
        adminGetUserDlc,
        adminGrantDlc,
        adminRevokeDlc,
        adminMe,
        adminListAdmins,
        adminAddAdmin,
        adminUpdateAdmin,
        adminRemoveAdmin,
        adminPromoteUser,
        adminListBackroomsMembers,
        adminUpdateBackroomsMember,
        adminAddBackroomsMember,
        adminRemoveBackroomsMember,
        adminListOnline,
        adminChatSend,
        adminChatInbox,
        adminChatBroadcast,
        guideAuthSync,
        guideChat,
        guideChatStream,
        guideSession,
        guideStatus,
        guideHumanInbox,
        guideHumanSessions,
        guideHumanJoin,
        guideHumanAccept,
        guideHumanReply,
        guideHumanSession,
        guideHumanAgents,
        guideHumanAgentAdd,
        guideHumanAgentRemove,
        guideSessionClose,
        guideHumanClose,
        guideHumanOfflineResolve,
        appealLogin,
        appealSession,
        appealReply,
        userType,
        isVip,
        rcFiles,
        rcRevealRecoveryKey,
        rcDeleteFile,
        rcMyKeys,
        afdianSelfCheck,
        rcSerialIssue,
        rcSerialMine,
        rcSerialRevoke,
        rcTokensMine,
        rcTokenRevoke,
        rcuList,
        rcuRevokedList,
        rcuPublish,
        rcuRevokeAdd,
        rcuRevokeRemove,
        rcuDownload,
        pentestApply,
        pentestMy,
        pentestUpdateMyTask,
        pentestRevoke,
        pentestReset,
        adminPentest,
        adminPentestAssign,
        adminPentestApprove,
        adminPentestReject,
        adminPentestReset,
        adminPentestRevoke,
        adminPentestTaskAdd,
        adminPentestTaskUpdate,
        adminPentestTaskDelete,
        loginEmailStart,
        loginFactor,
        passkeyLoginStart,
        passkeyLoginFinish,
        securityOverview,
        securityPolicy,
        totpSetup,
        totpEnable,
        totpDisable,
        regenerateRecoveryCodes,
        passkeySetup,
        passkeyEnable,
        passkeyDelete,
        setEnrollToken,
        rcBugs,
        rcSubmitBug,
        adminRcBugs,
        adminRcBugStatus,
        adminAfdianPurchases,
        adminAfdianReconcile,
        backroomsList,
        backroomsView,
        backroomsSubmit,
        backroomsUpdate,
        backroomsDelete,
        backroomsAdminDelete,
        backroomsRewrite,
        backroomsAiReview,
        backroomsAdvancedReview,
        backroomsDownloadStandard,
        backroomsLoadStandard,
        backroomsStandardUrl,
        backroomsBase,
        backroomsOpenLevel,
        backroomsPrefix,
        backroomsTypeList,
        backroomsTypeHot,
        backroomsHotRender,
        backroomsTypeMeta,
        backroomsTypeView,
        backroomsTypeOpen,
        backroomsTypeSubmit,
        backroomsTypeUpdate,
        backroomsTypeDelete,
        backroomsTypeRewrite,
        backroomsTypeAdminDelete
    };
    // ============================================================
    // EULA 强制同意门（当前版本 SHA256 校验）
    // ------------------------------------------------------------
    // 触发方式：
    //   1) 页面加载：已登录 → GET /eula/status，required=true 立即拉起同意页；
    //   2) 任意业务请求 → 403 且 detail.code=EULA_NOT_ACCEPTED；
    //   3) 登录成功 → 428 且 detail.code=EULA_NOT_ACCEPTED（凭据在 detail 里）。
    // 交互与后端内置验证页一致：滚动阅读 + 计时 7 秒 + 到达底部后才可同意；
    // 同意前全屏遮罩阻断页面其余操作，同意成功后提交 POST /eula/accept。
    // ============================================================
    var EULA_GATE_ID = "ziyit-eula-gate";
    var EULA_REQUIRE_SECONDS = 7;
    var eulaGate = {
        doc: null,
        after: null,
        timer: null,
        elapsed: 0,
        timeOk: false,
        bottomOk: false,
        submitting: false,
        checked: false,
        loading: false
    };
    var EULA_GATE_EXPORTS = {
        eulaStatus: eulaStatus,
        eulaContent: eulaContent,
        eulaAccept: eulaAccept,
        showEulaGate: showEulaGate,
        checkEulaOnLoad: checkEulaOnLoad
    };
    function eulaIsDark() {
        try {
            var t = document.documentElement.getAttribute("data-theme");
            if (t === "dark") return true;
            if (t === "light") return false;
            return !!(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
        } catch (e) {
            return false;
        }
    }
    function eulaInjectStyle() {
        try {
            if (document.getElementById("ziyit-eula-style")) return;
        } catch (e) {}
        var css = ""
            + "#ziyit-eula-gate{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,.5);z-index:2147483600;display:flex;align-items:center;justify-content:center;padding:16px;"
            + "font-family:\"Segoe UI\",\"Microsoft YaHei\",\"PingFang SC\",\"Helvetica Neue\",Arial,sans-serif;"
            + "--zg-primary:#0078d4;--zg-primary-dark:#005a9e;--zg-primary-light:#e8f3fb;--zg-warning:#f3a707;--zg-success:#28a745;"
            + "--zg-text:#333333;--zg-text2:#666666;--zg-disabled:#999999;--zg-border:#dddddd;--zg-border-light:#eeeeee;--zg-card:#ffffff;--zg-inverse:#ffffff;}"
            + "#ziyit-eula-gate.zg-dark{--zg-text:#e6e6e6;--zg-text2:#a8adb8;--zg-disabled:#6b7078;--zg-border:#3a3f48;--zg-border-light:#2c3038;--zg-card:#1f2229;--zg-primary-light:rgba(0,120,212,.18);}"
            + "#ziyit-eula-gate *{box-sizing:border-box;margin:0;padding:0;}"
            + "#ziyit-eula-gate .zg-modal{background:var(--zg-card);border-radius:8px;width:100%;max-width:640px;max-height:90vh;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 8px 24px rgba(0,0,0,.2);}"
            + "#ziyit-eula-gate .zg-head{padding:16px 22px;border-bottom:1px solid var(--zg-border-light);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;}"
            + "#ziyit-eula-gate .zg-head h2{font-size:17px;color:var(--zg-text);font-weight:600;}"
            + "#ziyit-eula-gate .zg-meta{font-size:12px;color:var(--zg-text2);margin-top:4px;}"
            + "#ziyit-eula-gate .zg-timer{font-size:13px;color:var(--zg-warning);white-space:nowrap;}"
            + "#ziyit-eula-gate .zg-timer.ok{color:var(--zg-success);}"
            + "#ziyit-eula-gate .zg-content{overflow-y:auto;padding:18px 22px;flex:1;font-size:14px;line-height:1.9;color:var(--zg-text);}"
            + "#ziyit-eula-gate .zg-content h1{font-size:20px;margin:16px 0 10px;}"
            + "#ziyit-eula-gate .zg-content h2{font-size:17px;margin:14px 0 8px;}"
            + "#ziyit-eula-gate .zg-content h3{font-size:15px;margin:12px 0 6px;}"
            + "#ziyit-eula-gate .zg-content p{margin:8px 0;}"
            + "#ziyit-eula-gate .zg-content ul,#ziyit-eula-gate .zg-content ol{padding-left:24px;margin:8px 0;}"
            + "#ziyit-eula-gate .zg-content li{margin:4px 0;}"
            + "#ziyit-eula-gate .zg-content a{color:var(--zg-primary);word-break:break-all;}"
            + "#ziyit-eula-gate .zg-content hr{border:none;border-top:1px solid var(--zg-border-light);margin:16px 0;}"
            + "#ziyit-eula-gate .zg-content blockquote{border-left:4px solid var(--zg-primary);background:var(--zg-primary-light);padding:8px 14px;margin:10px 0;color:var(--zg-text);}"
            + "#ziyit-eula-gate .zg-hint{font-size:12px;color:var(--zg-disabled);text-align:center;padding:6px 0 0;}"
            + "#ziyit-eula-gate .zg-foot{padding:14px 22px;border-top:1px solid var(--zg-border-light);display:flex;justify-content:flex-end;align-items:center;gap:12px;flex-wrap:wrap;}"
            + "#ziyit-eula-gate .zg-btn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:8px 24px;border:none;border-radius:6px;font-size:15px;font-weight:600;cursor:pointer;background:var(--zg-primary);color:var(--zg-inverse);transition:background .2s,transform .1s;}"
            + "#ziyit-eula-gate .zg-btn:hover:not(:disabled){background:var(--zg-primary-dark);}"
            + "#ziyit-eula-gate .zg-btn:not(:disabled):active{transform:scale(.98);}"
            + "#ziyit-eula-gate .zg-btn:disabled{background:#cccccc;color:#999999;cursor:not-allowed;}"
            + "#ziyit-eula-gate .zg-err{font-size:13px;color:#f25767;margin-right:auto;line-height:1.5;}"
            + "html.zg-lock,html.zg-lock body{overflow:hidden!important;}"
            + "@media (max-width:480px){#ziyit-eula-gate .zg-modal{max-height:96vh;}}";
        var st = document.createElement("style");
        st.id = "ziyit-eula-style";
        st.appendChild(document.createTextNode(css));
        document.head.appendChild(st);
    }
    function eulaEsc(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;").replace(/</g, "&lt;")
            .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    function eulaInline(s) {
        s = eulaEsc(s);
        s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
        s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
        return s;
    }
    function eulaRenderMd(md) {
        var lines = String(md || "").replace(/\r\n/g, "\n").split("\n");
        var html = [], i = 0;
        while (i < lines.length) {
            var line = lines[i];
            if (!line.trim()) { i++; continue; }
            if (/^#{1,3}\s/.test(line)) {
                var m = line.match(/^(#{1,3})\s+(.*)$/);
                html.push("<h" + m[1].length + ">" + eulaInline(m[2]) + "</h" + m[1].length + ">");
                i++; continue;
            }
            if (/^-{3,}$/.test(line.trim())) { html.push("<hr>"); i++; continue; }
            if (/^>\s?/.test(line)) {
                var q = [];
                while (i < lines.length && /^>\s?/.test(lines[i])) { q.push(eulaInline(lines[i].replace(/^>\s?/, ""))); i++; }
                html.push("<blockquote>" + q.join("<br>") + "</blockquote>"); continue;
            }
            if (/^[-*]\s+/.test(line)) {
                var items = [];
                while (i < lines.length && /^[-*]\s+/.test(lines[i])) { items.push("<li>" + eulaInline(lines[i].replace(/^[-*]\s+/, "")) + "</li>"); i++; }
                html.push("<ul>" + items.join("") + "</ul>"); continue;
            }
            if (/^\d+\.\s+/.test(line)) {
                var oitems = [];
                while (i < lines.length && /^\d+\.\s+/.test(lines[i])) { oitems.push("<li>" + eulaInline(lines[i].replace(/^\d+\.\s+/, "")) + "</li>"); i++; }
                html.push("<ol>" + oitems.join("") + "</ol>"); continue;
            }
            var p = [];
            while (i < lines.length && lines[i].trim() && !/^(#|>|[-*]\s|\d+\.\s)/.test(lines[i])) { p.push(eulaInline(lines[i])); i++; }
            html.push("<p>" + p.join("<br>") + "</p>");
        }
        return html.join("");
    }
    function eulaDecodeB64(str) {
        var bin = atob(str);
        var bytes = new Uint8Array(bin.length);
        for (var j = 0; j < bin.length; j++) bytes[j] = bin.charCodeAt(j);
        return new TextDecoder("utf-8").decode(bytes);
    }
    function eulaStatus() {
        return request("/eula/status");
    }
    function eulaMarkPending(on) {
        try {
            if (on) localStorage.setItem("ziyit_eula_pending", "1");
            else localStorage.removeItem("ziyit_eula_pending");
        } catch (e) {}
    }
    function eulaIsPending() {
        try {
            return localStorage.getItem("ziyit_eula_pending") === "1";
        } catch (e) {
            return false;
        }
    }
    function eulaContent() {
        return request("/eula");
    }
    function eulaAccept(sha256, version) {
        return post("/eula/accept", {
            agree: true,
            sha256: sha256 || "",
            version: version || ""
        });
    }
    function eulaCloseGate() {
        var mask = document.getElementById(EULA_GATE_ID);
        if (eulaGate.timer) { clearInterval(eulaGate.timer); eulaGate.timer = null; }
        if (mask && mask.parentNode) mask.parentNode.removeChild(mask);
        try { document.documentElement.classList.remove("zg-lock"); } catch (e) {}
        eulaGate.bottomOk = false;
        eulaGate.timeOk = false;
        eulaGate.elapsed = 0;
        eulaGate.submitting = false;
    }
    function showEulaGate(info, after) {
        try {
            if (typeof document === "undefined" || !document.body) return;
            var existing = document.getElementById(EULA_GATE_ID);
            if (existing) {
                if (typeof after === "function") eulaGate.after = after;
                return;
            }
            eulaInjectStyle();
            eulaGate.doc = null;
            eulaGate.after = typeof after === "function" ? after : null;
            eulaGate.elapsed = 0;
            eulaGate.timeOk = false;
            eulaGate.bottomOk = false;
            eulaGate.submitting = false;
            var ver = info && (info.version || info.eulaVersion) || "";
            var date = info && (info.updatedAt || "") || "";
            var mask = document.createElement("div");
            mask.id = EULA_GATE_ID;
            mask.className = eulaIsDark() ? "zg-dark" : "";
            mask.setAttribute("role", "dialog");
            mask.setAttribute("aria-modal", "true");
            mask.setAttribute("aria-label", "用户最终许可协议");
            mask.innerHTML = ""
                + '<div class="zg-modal">'
                + '  <div class="zg-head"><div><h2>用户最终许可协议（EULA）</h2>'
                + '    <div class="zg-meta" id="zgMeta">版本 ' + eulaEsc(ver || "-") + (date ? " · 更新于 " + eulaEsc(date) : "") + "</div></div>"
                + '    <div class="zg-timer" id="zgTimer">请滑动阅读，开始计时</div></div>'
                + '  <div class="zg-content" id="zgContent" tabindex="0"><p>协议内容加载中…</p></div>'
                + '  <div class="zg-hint" id="zgHint">请滑动至协议最底部以继续</div>'
                + '  <div class="zg-foot"><span class="zg-err" id="zgErr"></span>'
                + '    <button type="button" class="zg-btn" id="zgAgree" disabled>同意并继续</button></div>'
                + "</div>";
            document.body.appendChild(mask);
            try { document.documentElement.classList.add("zg-lock"); } catch (e) {}
            var content = document.getElementById("zgContent");
            var timerEl = document.getElementById("zgTimer");
            var hintEl = document.getElementById("zgHint");
            var errEl = document.getElementById("zgErr");
            var agreeBtn = document.getElementById("zgAgree");
            function syncBtn() {
                agreeBtn.disabled = !(eulaGate.timeOk && eulaGate.bottomOk) || eulaGate.submitting;
                if (eulaGate.timeOk) {
                    timerEl.textContent = "已阅读 " + EULA_REQUIRE_SECONDS + " 秒";
                    timerEl.className = "zg-timer ok";
                }
                if (eulaGate.bottomOk) hintEl.textContent = "已到达协议底部";
            }
            function startTimer() {
                if (eulaGate.timer) return;
                timerEl.textContent = "0 / " + EULA_REQUIRE_SECONDS + " 秒";
                eulaGate.timer = setInterval(function () {
                    eulaGate.elapsed++;
                    if (eulaGate.elapsed >= EULA_REQUIRE_SECONDS) {
                        eulaGate.elapsed = EULA_REQUIRE_SECONDS;
                        eulaGate.timeOk = true;
                        clearInterval(eulaGate.timer);
                        eulaGate.timer = null;
                    }
                    timerEl.textContent = eulaGate.elapsed + " / " + EULA_REQUIRE_SECONDS + " 秒";
                    syncBtn();
                }, 1000);
            }
            content.addEventListener("scroll", function () {
                if (!eulaGate.timeOk && !eulaGate.timer) startTimer();
                if (content.scrollTop + content.clientHeight >= content.scrollHeight - 4) eulaGate.bottomOk = true;
                syncBtn();
            });
            function loadDoc() {
                eulaGate.loading = true;
                eulaContent().then(function (data) {
                    eulaGate.loading = false;
                    eulaGate.doc = data || {};
                    try {
                        content.innerHTML = eulaRenderMd(eulaDecodeB64(data.content_base64 || ""));
                    } catch (e) {
                        content.innerHTML = "<p>协议内容加载失败，请刷新页面重试。</p>";
                    }
                    content.scrollTop = 0;
                    document.getElementById("zgMeta").textContent = "版本 " + (data.version || "-") + (data.updatedAt ? " · 更新于 " + data.updatedAt : "");
                    eulaGate.bottomOk = false;
                    eulaGate.timeOk = false;
                    eulaGate.elapsed = 0;
                    timerEl.textContent = "请滑动阅读，开始计时";
                    timerEl.className = "zg-timer";
                    hintEl.textContent = "请滑动至协议最底部以继续";
                    syncBtn();
                }, function () {
                    eulaGate.loading = false;
                    content.innerHTML = "<p>协议内容加载失败，请检查网络后重试。</p>";
                });
            }
            agreeBtn.addEventListener("click", function () {
                if (agreeBtn.disabled || eulaGate.submitting) return;
                if (!eulaGate.doc) {
                    errEl.textContent = "协议尚未加载完成，请稍候。";
                    return;
                }
                errEl.textContent = "";
                eulaGate.submitting = true;
                agreeBtn.disabled = true;
                agreeBtn.textContent = "提交中…";
                eulaAccept(eulaGate.doc.sha256, eulaGate.doc.version).then(function () {
                    var cb = eulaGate.after;
                    eulaMarkPending(false);
                    eulaCloseGate();
                    if (typeof window.ZIYIT_EULA_AFTER_ACCEPT === "function") {
                        try { window.ZIYIT_EULA_AFTER_ACCEPT(); } catch (e) { window.location.reload(); }
                    } else if (typeof cb === "function") {
                        cb();
                    } else {
                        window.location.reload();
                    }
                }, function (err) {
                    eulaGate.submitting = false;
                    agreeBtn.textContent = "同意并继续";
                    syncBtn();
                    if (err && err.status === 409) {
                        errEl.textContent = "协议刚刚更新，正在重新加载…";
                        loadDoc();
                    } else {
                        errEl.textContent = "提交失败：" + (err && err.message || "请稍后重试");
                    }
                });
            });
            loadDoc();
        } catch (e) {
            try { console.warn("[EULA] 同意页渲染失败：", e); } catch (x) {}
        }
    }
    function checkEulaOnLoad() {
        if (eulaGate.checked) return;
        eulaGate.checked = true;
        if (typeof document === "undefined") return;
        if (!getToken() && !getRememberToken()) return;
        // 上一轮已被判定未同意：先立刻拉起遮罩（避免业务页面内容闪现），再用 status 校准
        if (eulaIsPending()) showEulaGate({});
        eulaStatus().then(function (st) {
            if (st && st.authenticated && st.required) {
                eulaMarkPending(true);
                showEulaGate(st);
            } else {
                eulaMarkPending(false);
                if (document.getElementById(EULA_GATE_ID)) eulaCloseGate();
            }
        }).catch(function (err) {
            if (err && err.status === 403 && err.data && err.data.detail
                    && err.data.detail.code === "EULA_NOT_ACCEPTED") {
                eulaMarkPending(true);
                showEulaGate(err.data.detail);
            }
        });
    }
    if (typeof document !== "undefined") {
        if (document.readyState === "loading") {
            document.addEventListener("DOMContentLoaded", checkEulaOnLoad);
        } else {
            setTimeout(checkEulaOnLoad, 0);
        }
    }
    for (var _eulaKey in EULA_GATE_EXPORTS) {
        if (Object.prototype.hasOwnProperty.call(EULA_GATE_EXPORTS, _eulaKey)) {
            ZIYIT_API[_eulaKey] = EULA_GATE_EXPORTS[_eulaKey];
        }
    }
})();
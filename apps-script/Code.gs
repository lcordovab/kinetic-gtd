/**
 * Kinetic GTD — Zero-Leak Google Apps Script Bridge Reference
 *
 * Paste `doGet` and `doPost` into your spreadsheet's Extensions -> Apps Script
 * editor while preserving your private `SYNC_TOKEN` and `syncGmailWait72h()`.
 *
 * Supported `Waiting_For` columns (exact match with `syncGmailWait72h()`):
 *   thread_id | recipient | subject | sent_at | followup_due_at |
 *   nudge_count | status | updated_at | draft_created
 *
 * Manual-only rule: `REPLIED` rows remain active in the cockpit until manually
 * resolved via `RESOLVE_WAITING`, which also removes the `GTD-Wait` Gmail label.
 *
 * CORS Rule: Browser POST requests send `Content-Type: text/plain;charset=utf-8`
 * with a JSON string body to avoid OPTIONS preflight requests.
 */

var SYNC_TOKEN = "YOUR_SECURE_TOKEN_HERE";
var FOLLOWUP_WINDOW_MS = 72 * 60 * 60 * 1000;

function jsonResponse(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function normalizeCellValue(val) {
  return val instanceof Date ? val.toISOString() : val;
}

function isRowEmpty(row) {
  for (var i = 0; i < row.length; i++) {
    if (String(row[i] === null || row[i] === undefined ? "" : row[i]).trim() !== "") {
      return false;
    }
  }
  return true;
}

function getHeaderIndex(headers, name) {
  var target = String(name || "").trim().toLowerCase();
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i] || "").trim().toLowerCase() === target) {
      return i;
    }
  }
  return -1;
}

function parseKitObject(raw) {
  if (!raw) return { fields: [] };
  if (typeof raw === "object" && !Array.isArray(raw)) return raw;
  try {
    var parsed = JSON.parse(String(raw));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch (err) {
    return { Note: String(raw) };
  }
  return { fields: [] };
}

function updateTaskWaitingFallback(ss, taskId, mode, data, nowIso) {
  if (!taskId) return false;
  var tasksSheet = ss.getSheetByName("Tasks");
  if (!tasksSheet) return false;
  var rows = tasksSheet.getDataRange().getValues();
  if (rows.length <= 1) return false;

  var headers = rows[0];
  var idCol = getHeaderIndex(headers, "id");
  var statusCol = getHeaderIndex(headers, "status");
  var kitCol = getHeaderIndex(headers, "kit_json");
  var updatedCol = getHeaderIndex(headers, "updated_at");
  if (idCol === -1) return false;

  var targetId = String(taskId).trim();
  for (var r = 1; r < rows.length; r++) {
    if (String(rows[r][idCol]).trim() !== targetId) continue;

    if (mode === "RESOLVE") {
      if (statusCol !== -1) {
        tasksSheet.getRange(r + 1, statusCol + 1).setValue("DONE");
      }
      if (updatedCol !== -1) {
        tasksSheet.getRange(r + 1, updatedCol + 1).setValue(nowIso);
      }
      return true;
    }

    if (mode === "NUDGE") {
      if (kitCol !== -1) {
        var kitObj = parseKitObject(rows[r][kitCol]);
        var existingMeta =
          kitObj._waiting && typeof kitObj._waiting === "object" ? kitObj._waiting : {};
        var currentNudge = Number(existingMeta.nudge_count);
        if (!isFinite(currentNudge) || currentNudge < 0) currentNudge = 0;
        var requestedNudge = Number(data.nudge_count);
        var nextNudge = Math.max(
          currentNudge + 1,
          isFinite(requestedNudge) && requestedNudge > 0 ? Math.round(requestedNudge) : 0
        );
        var nextDue =
          String(data.followup_due_at || "").trim() ||
          new Date(Date.now() + FOLLOWUP_WINDOW_MS).toISOString();
        var nextSent = String(data.sent_at || existingMeta.sent_at || nowIso).trim();

        kitObj._waiting = {
          sent_at: nextSent,
          followup_due_at: nextDue,
          nudge_count: nextNudge
        };
        if (existingMeta.thread_ref) kitObj._waiting.thread_ref = existingMeta.thread_ref;
        if (existingMeta.recipient_lang) kitObj._waiting.recipient_lang = existingMeta.recipient_lang;
        if (existingMeta.recipient) kitObj._waiting.recipient = existingMeta.recipient;
        if (existingMeta.subject) kitObj._waiting.subject = existingMeta.subject;

        tasksSheet.getRange(r + 1, kitCol + 1).setValue(JSON.stringify(kitObj));
      }
      if (updatedCol !== -1) {
        tasksSheet.getRange(r + 1, updatedCol + 1).setValue(nowIso);
      }
      return true;
    }
  }
  return false;
}

function doGet(e) {
  try {
    var token = e && e.parameter ? e.parameter.token : "";
    if (token !== SYNC_TOKEN) {
      return jsonResponse({
        status: "error",
        message: "Unauthorized: Invalid SYNC_TOKEN."
      });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var payload = {
      status: "success",
      timestamp: new Date().toISOString(),
      tabs: {},
      radar: {
        upcoming_events: [],
        holidays: [],
        birthdays: [],
        visitor_flag: false
      },
      gmail_replies: []
    };

    // 1. Read all 8 Core Tabs (including Waiting_For)
    var tabNames = [
      "Tasks",
      "Waiting_For",
      "Projects",
      "Autopilot",
      "Wellness_Log",
      "Price_Watch",
      "Brain_Park",
      "Config_Radar"
    ];

    tabNames.forEach(function(sheetName) {
      var sheet = ss.getSheetByName(sheetName);
      if (!sheet) {
        payload.tabs[sheetName] = [];
        return;
      }
      var data = sheet.getDataRange().getValues();
      if (data.length <= 1) {
        payload.tabs[sheetName] = [];
        return;
      }
      var headers = data[0];
      var rows = [];
      for (var r = 1; r < data.length; r++) {
        if (isRowEmpty(data[r])) continue;
        var rowObj = {};
        for (var c = 0; c < headers.length; c++) {
          var key = String(headers[c] || "").trim();
          if (!key) continue;
          rowObj[key] = normalizeCellValue(data[r][c]);
        }
        rows.push(rowObj);
      }
      payload.tabs[sheetName] = rows;
    });

    // 2. Scan Google Calendar (Next 14 Days) using generic keywords only
    var now = new Date();
    var fourteenDaysOut = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    var primaryCal = CalendarApp.getDefaultCalendar();

    if (primaryCal) {
      var events = primaryCal.getEvents(now, fourteenDaysOut);
      events.forEach(function(evt) {
        var title = evt.getTitle();
        var titleLower = title.toLowerCase();
        var eventItem = {
          title: title,
          start: evt.getStartTime().toISOString(),
          end: evt.getEndTime().toISOString()
        };

        payload.radar.upcoming_events.push(eventItem);

        if (titleLower.indexOf("birthday") !== -1 || titleLower.indexOf("compleanno") !== -1) {
          payload.radar.birthdays.push(eventItem);
        }

        if (
          titleLower.indexOf("natale") !== -1 ||
          titleLower.indexOf("christmas") !== -1 ||
          titleLower.indexOf("capodanno") !== -1 ||
          titleLower.indexOf("new year") !== -1
        ) {
          payload.radar.holidays.push(eventItem);
        }

        if (
          titleLower.indexOf("visit") !== -1 ||
          titleLower.indexOf("ospite") !== -1 ||
          titleLower.indexOf("tecnico") !== -1 ||
          titleLower.indexOf("idraulico") !== -1 ||
          titleLower.indexOf("clean") !== -1
        ) {
          payload.radar.visitor_flag = true;
        }
      });
    }

    // 3. Gmail GTD-Wait Reply Check (optional scope)
    try {
      var threads = GmailApp.search("label:GTD-Wait is:unread", 0, 5);
      threads.forEach(function(thread) {
        payload.gmail_replies.push({
          subject: thread.getFirstMessageSubject(),
          snippet: thread.getLastMessageSubject(),
          id: thread.getId()
        });
      });
    } catch (gmailErr) {
      payload.gmail_replies = [];
    }

    return jsonResponse(payload);
  } catch (error) {
    return jsonResponse({
      status: "error",
      message: error.toString()
    });
  }
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({
        status: "error",
        message: "Missing POST body payload."
      });
    }

    var data = JSON.parse(e.postData.contents);
    if (data.token !== SYNC_TOKEN) {
      return jsonResponse({
        status: "error",
        message: "Unauthorized: Invalid SYNC_TOKEN."
      });
    }

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var action = data.action;
    var nowIso = new Date().toISOString();

    if (action === "COMPLETE_TASK") {
      var tasksSheet = ss.getSheetByName("Tasks");
      var tData = tasksSheet.getDataRange().getValues();
      var idIndex = getHeaderIndex(tData[0], "id");
      var statusIndex = getHeaderIndex(tData[0], "status");
      var updatedIndex = getHeaderIndex(tData[0], "updated_at");

      for (var i = 1; i < tData.length; i++) {
        if (String(tData[i][idIndex]) === String(data.task_id)) {
          tasksSheet.getRange(i + 1, statusIndex + 1).setValue("DONE");
          if (updatedIndex !== -1) {
            tasksSheet.getRange(i + 1, updatedIndex + 1).setValue(nowIso);
          }
          break;
        }
      }
      return jsonResponse({ status: "success", task_id: data.task_id });
    }

    if (action === "REOPEN_TASK") {
      var targetTaskId = String(data.task_id || "").trim();
      var targetDate = String(data.date || "").trim();
      var targetNotes = String(data.notes || "").trim();
      var reopenedTask = false;
      var removedLog = false;

      if (targetTaskId && targetTaskId.toUpperCase() !== "MANUAL") {
        var rtSheet = ss.getSheetByName("Tasks");
        if (rtSheet) {
          var rtData = rtSheet.getDataRange().getValues();
          if (rtData.length > 1) {
            var rtIdIndex = getHeaderIndex(rtData[0], "id");
            var rtStatusIndex = getHeaderIndex(rtData[0], "status");
            var rtUpdatedIndex = getHeaderIndex(rtData[0], "updated_at");
            if (rtIdIndex !== -1 && rtStatusIndex !== -1) {
              for (var ri = 1; ri < rtData.length; ri++) {
                if (String(rtData[ri][rtIdIndex]).trim() === targetTaskId) {
                  rtSheet.getRange(ri + 1, rtStatusIndex + 1).setValue("ACTIVE");
                  if (rtUpdatedIndex !== -1) {
                    rtSheet.getRange(ri + 1, rtUpdatedIndex + 1).setValue(nowIso);
                  }
                  reopenedTask = true;
                  break;
                }
              }
            }
          }
        }
      }

      var rwSheet = ss.getSheetByName("Wellness_Log");
      if (rwSheet) {
        var rwData = rwSheet.getDataRange().getValues();
        if (rwData.length > 1) {
          var rwHeaders = rwData[0];
          var rwDateCol = getHeaderIndex(rwHeaders, "date");
          var rwTaskCol = getHeaderIndex(rwHeaders, "task_id");
          var rwActionCol = getHeaderIndex(rwHeaders, "action_type");
          var rwNotesCol = getHeaderIndex(rwHeaders, "notes");
          var completionTypes = {
            COMPLETION: true,
            COMPLETE: true,
            COMPLETED: true,
            DONE: true,
            TASK_COMPLETE: true,
            TASK_COMPLETED: true
          };

          for (var wr = rwData.length - 1; wr >= 1; wr--) {
            var actionType = rwActionCol !== -1 ? String(rwData[wr][rwActionCol] || "").trim().toUpperCase() : "";
            if (!completionTypes[actionType]) continue;

            if (targetTaskId && targetTaskId.toUpperCase() !== "MANUAL") {
              if (rwTaskCol !== -1 && String(rwData[wr][rwTaskCol] || "").trim() === targetTaskId) {
                rwSheet.deleteRow(wr + 1);
                removedLog = true;
                break;
              }
            } else {
              var rawDateVal = rwDateCol !== -1 ? normalizeCellValue(rwData[wr][rwDateCol]) : "";
              var rowDateStr = String(rawDateVal || "").trim();
              var rowNotesStr = rwNotesCol !== -1 ? String(rwData[wr][rwNotesCol] || "").trim() : "";
              var dateMatches = Boolean(targetDate) && (rowDateStr === targetDate || rowDateStr.indexOf(targetDate) === 0);
              var notesMatches = !targetNotes || rowNotesStr === targetNotes;
              if (dateMatches && notesMatches) {
                rwSheet.deleteRow(wr + 1);
                removedLog = true;
                break;
              }
            }
          }
        }
      }

      return jsonResponse({
        status: "success",
        task_id: targetTaskId,
        reopened_task: reopenedTask,
        removed_log: removedLog
      });
    }

    if (action === "ADD_BRAIN_PARK") {
      var bpSheet = ss.getSheetByName("Brain_Park");
      bpSheet.appendRow([nowIso, data.raw_text, data.lang_detected || "EN", "UNPROCESSED"]);
      return jsonResponse({ status: "success" });
    }

    if (action === "UPDATE_KIT") {
      var kitSheet = ss.getSheetByName("Tasks");
      var valData = kitSheet.getDataRange().getValues();
      var idCol = getHeaderIndex(valData[0], "id");
      var kitCol = getHeaderIndex(valData[0], "kit_json");
      var upCol = getHeaderIndex(valData[0], "updated_at");

      for (var k = 1; k < valData.length; k++) {
        if (String(valData[k][idCol]) === String(data.task_id)) {
          kitSheet.getRange(k + 1, kitCol + 1).setValue(JSON.stringify(data.kit_json));
          if (upCol !== -1) {
            kitSheet.getRange(k + 1, upCol + 1).setValue(nowIso);
          }
          break;
        }
      }
      return jsonResponse({ status: "success" });
    }

    if (action === "MOVE_TO_WAIT") {
      var taskSh = ss.getSheetByName("Tasks");
      var d = taskSh.getDataRange().getValues();
      var idX = getHeaderIndex(d[0], "id");
      var stX = getHeaderIndex(d[0], "status");
      var upX = getHeaderIndex(d[0], "updated_at");

      for (var w = 1; w < d.length; w++) {
        if (String(d[w][idX]) === String(data.task_id)) {
          taskSh.getRange(w + 1, stX + 1).setValue("WAIT");
          if (upX !== -1) {
            taskSh.getRange(w + 1, upX + 1).setValue(nowIso);
          }
          break;
        }
      }
      return jsonResponse({ status: "success" });
    }

    if (action === "NUDGE_WAITING") {
      var targetThreadId = String(data.thread_id || data.thread_ref || data.id || "").trim();
      var targetTaskId = String(data.task_id || data.id || "").trim();
      var wfUpdatedAt = String(data.updated_at || nowIso).trim();
      var nextFollowupDue =
        String(data.followup_due_at || "").trim() ||
        new Date(Date.now() + FOLLOWUP_WINDOW_MS).toISOString();
      var matchedWaiting = false;

      var wfSheet = ss.getSheetByName("Waiting_For");
      if (wfSheet && targetThreadId) {
        var wfData = wfSheet.getDataRange().getValues();
        if (wfData.length > 1) {
          var wfHeaders = wfData[0];
          var wfThreadCol = getHeaderIndex(wfHeaders, "thread_id");
          var wfDueCol = getHeaderIndex(wfHeaders, "followup_due_at");
          var wfNudgeCol = getHeaderIndex(wfHeaders, "nudge_count");
          var wfStatusCol = getHeaderIndex(wfHeaders, "status");
          var wfUpdatedCol = getHeaderIndex(wfHeaders, "updated_at");

          if (wfThreadCol !== -1) {
            for (var wf = 1; wf < wfData.length; wf++) {
              if (String(wfData[wf][wfThreadCol]).trim() === targetThreadId) {
                var currentNudge = wfNudgeCol !== -1 ? Number(wfData[wf][wfNudgeCol]) : 0;
                if (!isFinite(currentNudge) || currentNudge < 0) currentNudge = 0;
                var requestedNudge = Number(data.nudge_count);
                var nextNudge = Math.max(
                  currentNudge + 1,
                  isFinite(requestedNudge) && requestedNudge > 0 ? Math.round(requestedNudge) : 0
                );

                if (wfNudgeCol !== -1) {
                  wfSheet.getRange(wf + 1, wfNudgeCol + 1).setValue(nextNudge);
                }
                if (wfDueCol !== -1) {
                  wfSheet.getRange(wf + 1, wfDueCol + 1).setValue(nextFollowupDue);
                }
                if (wfStatusCol !== -1) {
                  wfSheet.getRange(wf + 1, wfStatusCol + 1).setValue("WAITING");
                }
                if (wfUpdatedCol !== -1) {
                  wfSheet.getRange(wf + 1, wfUpdatedCol + 1).setValue(wfUpdatedAt);
                }
                matchedWaiting = true;
                break;
              }
            }
          }
        }
      }

      if (!matchedWaiting && targetTaskId) {
        updateTaskWaitingFallback(ss, targetTaskId, "NUDGE", data, wfUpdatedAt);
      }

      return jsonResponse({
        status: "success",
        thread_id: targetThreadId,
        matched_waiting_for: matchedWaiting
      });
    }

    if (action === "RESOLVE_WAITING") {
      var resolveThreadId = String(data.thread_id || data.thread_ref || data.id || "").trim();
      var resolveTaskId = String(data.task_id || "").trim();
      var resolveFallbackTaskId = String(data.task_id || data.id || "").trim();
      var resolvedUpdatedAt = String(data.updated_at || data.resolved_at || nowIso).trim();
      var matchedResolve = false;

      var rSheet = ss.getSheetByName("Waiting_For");
      if (rSheet && resolveThreadId) {
        var rData = rSheet.getDataRange().getValues();
        if (rData.length > 1) {
          var rHeaders = rData[0];
          var rThreadCol = getHeaderIndex(rHeaders, "thread_id");
          var rStatusCol = getHeaderIndex(rHeaders, "status");
          var rUpdatedCol = getHeaderIndex(rHeaders, "updated_at");

          if (rThreadCol !== -1) {
            for (var rr = 1; rr < rData.length; rr++) {
              if (String(rData[rr][rThreadCol]).trim() === resolveThreadId) {
                if (rStatusCol !== -1) {
                  rSheet.getRange(rr + 1, rStatusCol + 1).setValue("RESOLVED");
                }
                if (rUpdatedCol !== -1) {
                  rSheet.getRange(rr + 1, rUpdatedCol + 1).setValue(resolvedUpdatedAt);
                }
                matchedResolve = true;
                break;
              }
            }
          }
        }
      }

      if (resolveTaskId) {
        updateTaskWaitingFallback(ss, resolveTaskId, "RESOLVE", data, resolvedUpdatedAt);
      } else if (!matchedResolve && resolveFallbackTaskId) {
        updateTaskWaitingFallback(ss, resolveFallbackTaskId, "RESOLVE", data, resolvedUpdatedAt);
      }

      var labelRemoved = false;
      if (matchedResolve && resolveThreadId) {
        try {
          var waitLabel = GmailApp.getUserLabelByName("GTD-Wait");
          if (waitLabel) {
            var gmailThread = GmailApp.getThreadById(resolveThreadId);
            if (gmailThread) {
              gmailThread.removeLabel(waitLabel);
              labelRemoved = true;
            }
          }
        } catch (gmailLabelErr) {
          // Keep Sheets resolution resilient if Gmail scope or thread ID is unavailable
        }
      }

      return jsonResponse({
        status: "success",
        thread_id: resolveThreadId,
        matched_waiting_for: matchedResolve,
        label_removed: labelRemoved
      });
    }

    if (action === "UPDATE_AUTOPILOT") {
      var autoSheet = ss.getSheetByName("Autopilot");
      var matchedAutopilot = false;
      if (autoSheet) {
        var aData = autoSheet.getDataRange().getValues();
        if (aData.length > 1) {
          var aHeaders = aData[0];
          var aIdCol = getHeaderIndex(aHeaders, "id");
          var aStatCol = getHeaderIndex(aHeaders, "status_value");
          var aDueCol = getHeaderIndex(aHeaders, "next_due_date");
          var aApStatusCol = getHeaderIndex(aHeaders, "autopilot_status");
          var targetAutoId = String(data.id || "").trim();

          if (aIdCol !== -1 && targetAutoId) {
            for (var a = 1; a < aData.length; a++) {
              if (String(aData[a][aIdCol] || "").trim() === targetAutoId) {
                if (aStatCol !== -1 && data.status_value !== undefined) {
                  autoSheet.getRange(a + 1, aStatCol + 1).setValue(data.status_value);
                }
                if (aDueCol !== -1 && data.next_due_date !== undefined) {
                  var dueRange = autoSheet.getRange(a + 1, aDueCol + 1);
                  dueRange.setNumberFormat("@");
                  dueRange.setValue(String(data.next_due_date).trim());
                }
                if (aApStatusCol !== -1 && data.autopilot_status !== undefined) {
                  autoSheet
                    .getRange(a + 1, aApStatusCol + 1)
                    .setValue(String(data.autopilot_status).trim().toUpperCase());
                }
                matchedAutopilot = true;
                break;
              }
            }
          }
        }
      }
      return jsonResponse({ status: "success", id: data.id, matched: matchedAutopilot });
    }

    if (action === "LOG_WELLNESS") {
      var wSheet = ss.getSheetByName("Wellness_Log");
      wSheet.appendRow([
        data.date || nowIso.split("T")[0],
        data.week_label || "W-ACTUAL",
        data.task_id || "MANUAL",
        data.action_type || "REST",
        data.qual_tag || "Peace Protected",
        data.impact_points || 1,
        data.notes || ""
      ]);
      return jsonResponse({ status: "success" });
    }

    if (action === "SIMPLIFY_PROJECT") {
      var prjSheet = ss.getSheetByName("Projects");
      var pData = prjSheet.getDataRange().getValues();
      var pCodeCol = getHeaderIndex(pData[0], "code");
      var pStatusCol = getHeaderIndex(pData[0], "status");
      var pTaskCol = getHeaderIndex(pData[0], "active_task_id");
      var nextPrjStatus = String(data.status || "SIMPLIFIED").trim().toUpperCase();

      for (var p = 1; p < pData.length; p++) {
        if (String(pData[p][pCodeCol]) === String(data.project_code)) {
          if (pTaskCol !== -1 && data.active_task_id !== undefined) {
            prjSheet.getRange(p + 1, pTaskCol + 1).setValue(data.active_task_id);
          }
          if (pStatusCol !== -1) {
            prjSheet.getRange(p + 1, pStatusCol + 1).setValue(nextPrjStatus || "SIMPLIFIED");
          }
          break;
        }
      }
      return jsonResponse({ status: "success", status_updated: nextPrjStatus || "SIMPLIFIED" });
    }

    if (action === "ACTIVATE_PROJECT") {
      var projSheet = ss.getSheetByName("Projects");
      var prData = projSheet.getDataRange().getValues();
      var cCol = getHeaderIndex(prData[0], "code");
      var sCol = getHeaderIndex(prData[0], "status");

      for (var pj = 1; pj < prData.length; pj++) {
        if (String(prData[pj][cCol]) === String(data.project_code)) {
          projSheet.getRange(pj + 1, sCol + 1).setValue("ACTIVE");
        } else if (data.deactivate_code && String(prData[pj][cCol]) === String(data.deactivate_code)) {
          projSheet.getRange(pj + 1, sCol + 1).setValue("PARKED");
        }
      }
      return jsonResponse({ status: "success" });
    }

    return jsonResponse({
      status: "error",
      message: "Unsupported action parameter."
    });
  } catch (err) {
    return jsonResponse({
      status: "error",
      message: err.toString()
    });
  }
}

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
 * Optional differentiation columns (`Waiting_For` & `Tasks`):
 *   wait_type (FOLLOW_UP | WAITING_DATE) | wait_until_date (YYYY-MM-DD)
 *   For Tasks-backed items, wait_type and wait_until_date are also persisted
 *   inside `Tasks.kit_json._waiting`.
 *
 * Manual-only rule: `REPLIED` rows remain active in the cockpit until manually
 * resolved via `RESOLVE_WAITING`, which also removes the `GTD-Wait` Gmail label.
 *
 * CORS Rule: Browser POST requests send `Content-Type: text/plain;charset=utf-8`
 * with a JSON string body to avoid OPTIONS preflight requests.
 */

var SYNC_TOKEN = "YOUR_SECURE_TOKEN_HERE";
var FOLLOWUP_WINDOW_MS = 72 * 60 * 60 * 1000;
var ROME_TZ = "Europe/Rome";

function jsonResponse(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function formatDateOnly(val, tz) {
  if (val === null || val === undefined || val === "") return "";
  var effectiveTz = tz || ROME_TZ;
  if (val instanceof Date) {
    return Utilities.formatDate(val, effectiveTz, "yyyy-MM-dd");
  }
  var s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  var parsed = Date.parse(s);
  if (!isNaN(parsed)) {
    return Utilities.formatDate(new Date(parsed), effectiveTz, "yyyy-MM-dd");
  }
  return s;
}

function normalizeCellValue(val, headerName, tz) {
  var h = String(headerName || "").trim().toLowerCase();
  if (h === "date") {
    return formatDateOnly(val, ROME_TZ);
  }
  if (h === "wait_until_date" || h === "next_due_date") {
    return formatDateOnly(val, tz);
  }
  return val instanceof Date ? val.toISOString() : val;
}

function normalizeWaitTypeGas(val) {
  var s = String(val || "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (
    s === "WAITING_DATE" ||
    s === "WAIT_DATE" ||
    s === "WAITING_BY_DATE" ||
    s === "BY_DATE" ||
    s === "DATE"
  ) {
    return "WAITING_DATE";
  }
  if (s === "FOLLOW_UP" || s === "FOLLOWUP" || s === "EMAIL" || s === "72H") {
    return "FOLLOW_UP";
  }
  return "";
}

function isGmailHexThreadId(val) {
  return /^[0-9a-f]{12,32}$/i.test(String(val || "").trim());
}

function setDateOnlyCell(sheet, rowOneIndexed, colOneIndexed, dateStr) {
  var range = sheet.getRange(rowOneIndexed, colOneIndexed);
  range.setNumberFormat("@");
  range.setValue(String(dateStr || "").trim());
}

function findWaitingForRow(wfData, targetThreadId, targetId) {
  if (!wfData || wfData.length <= 1) return -1;
  var headers = wfData[0];
  var threadCol = getHeaderIndex(headers, "thread_id");
  var idCol = getHeaderIndex(headers, "id");
  var cleanThread = String(targetThreadId || "").trim();
  var cleanId = String(targetId || "").trim();

  for (var i = 1; i < wfData.length; i++) {
    if (cleanThread && threadCol !== -1 && String(wfData[i][threadCol] || "").trim() === cleanThread) {
      return i;
    }
    if (cleanId && idCol !== -1 && String(wfData[i][idCol] || "").trim() === cleanId) {
      return i;
    }
    if (cleanId && threadCol !== -1 && String(wfData[i][threadCol] || "").trim() === cleanId) {
      return i;
    }
  }
  return -1;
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
  var waitTypeCol = getHeaderIndex(headers, "wait_type");
  var waitDateCol = getHeaderIndex(headers, "wait_until_date");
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

    if (mode === "ACTIVATE") {
      if (statusCol !== -1) {
        tasksSheet.getRange(r + 1, statusCol + 1).setValue("ACTIVE");
      }
      if (waitTypeCol !== -1) {
        tasksSheet.getRange(r + 1, waitTypeCol + 1).setValue("");
      }
      if (waitDateCol !== -1) {
        setDateOnlyCell(tasksSheet, r + 1, waitDateCol + 1, "");
      }
      if (kitCol !== -1) {
        var actKit = parseKitObject(rows[r][kitCol]);
        if (actKit._waiting) {
          delete actKit._waiting;
          tasksSheet.getRange(r + 1, kitCol + 1).setValue(JSON.stringify(actKit));
        }
      }
      if (updatedCol !== -1) {
        tasksSheet.getRange(r + 1, updatedCol + 1).setValue(nowIso);
      }
      return true;
    }

    if (mode === "MOVE_TO_WAIT") {
      var moveType = normalizeWaitTypeGas(data.wait_type);
      var moveDate = String(data.wait_until_date || "").trim();
      if (statusCol !== -1) {
        tasksSheet.getRange(r + 1, statusCol + 1).setValue("WAIT");
      }
      if (waitTypeCol !== -1 && moveType) {
        tasksSheet.getRange(r + 1, waitTypeCol + 1).setValue(moveType);
      }
      if (waitDateCol !== -1 && moveDate) {
        setDateOnlyCell(tasksSheet, r + 1, waitDateCol + 1, moveDate);
      }
      if (kitCol !== -1) {
        var moveKit = parseKitObject(rows[r][kitCol]);
        var moveMeta =
          moveKit._waiting && typeof moveKit._waiting === "object" ? moveKit._waiting : {};
        if (moveType) moveMeta.wait_type = moveType;
        if (moveDate) moveMeta.wait_until_date = moveDate;
        if (data.sent_at) moveMeta.sent_at = String(data.sent_at).trim();
        if (moveType === "WAITING_DATE") {
          delete moveMeta.followup_due_at;
        } else if (data.followup_due_at) {
          moveMeta.followup_due_at = String(data.followup_due_at).trim();
        }
        if (data.nudge_count !== undefined) {
          var moveNudge = Number(data.nudge_count);
          if (isFinite(moveNudge) && moveNudge >= 0) {
            moveMeta.nudge_count = Math.round(moveNudge);
          }
        }
        if (data.recipient_lang) moveMeta.recipient_lang = String(data.recipient_lang).trim();
        moveKit._waiting = moveMeta;
        tasksSheet.getRange(r + 1, kitCol + 1).setValue(JSON.stringify(moveKit));
      }
      if (updatedCol !== -1) {
        tasksSheet.getRange(r + 1, updatedCol + 1).setValue(nowIso);
      }
      return true;
    }

    if (mode === "UPDATE_DATE") {
      var nextWaitDate = String(data.wait_until_date || "").trim();
      if (waitTypeCol !== -1) {
        tasksSheet.getRange(r + 1, waitTypeCol + 1).setValue("WAITING_DATE");
      }
      if (waitDateCol !== -1) {
        setDateOnlyCell(tasksSheet, r + 1, waitDateCol + 1, nextWaitDate);
      }
      if (kitCol !== -1) {
        var dateKit = parseKitObject(rows[r][kitCol]);
        var dateMeta =
          dateKit._waiting && typeof dateKit._waiting === "object" ? dateKit._waiting : {};
        dateMeta.wait_type = "WAITING_DATE";
        dateMeta.wait_until_date = nextWaitDate;
        delete dateMeta.followup_due_at;
        dateKit._waiting = dateMeta;
        tasksSheet.getRange(r + 1, kitCol + 1).setValue(JSON.stringify(dateKit));
      }
      if (updatedCol !== -1) {
        tasksSheet.getRange(r + 1, updatedCol + 1).setValue(nowIso);
      }
      return true;
    }

    if (mode === "NUDGE") {
      var nudgeType = normalizeWaitTypeGas(data.wait_type) || "FOLLOW_UP";
      if (waitTypeCol !== -1) {
        tasksSheet.getRange(r + 1, waitTypeCol + 1).setValue(nudgeType);
      }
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
          wait_type: nudgeType,
          sent_at: nextSent,
          followup_due_at: nextDue,
          nudge_count: nextNudge
        };
        if (existingMeta.wait_until_date) kitObj._waiting.wait_until_date = existingMeta.wait_until_date;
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
    var sheetTz = ss.getSpreadsheetTimeZone() || "UTC";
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
          rowObj[key] = normalizeCellValue(data[r][c], key, sheetTz);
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
      var bpTs = String(data.timestamp || nowIso).trim();
      var bpId = String(data.id || "").trim();
      var bpLang = data.lang_detected || "EN";
      var bpAdded = false;

      if (bpSheet && bpSheet.getLastRow() >= 1) {
        var bpAddHeaders = bpSheet
          .getRange(1, 1, 1, Math.max(1, bpSheet.getLastColumn()))
          .getValues()[0];
        var bpAddIdCol = getHeaderIndex(bpAddHeaders, "id");
        if (bpAddIdCol !== -1) {
          var newBpRow = new Array(bpAddHeaders.length);
          for (var bh = 0; bh < bpAddHeaders.length; bh++) newBpRow[bh] = "";
          var setBpField = function(name, value) {
            var idx = getHeaderIndex(bpAddHeaders, name);
            if (idx !== -1) newBpRow[idx] = value;
          };
          setBpField("id", bpId);
          setBpField("timestamp", bpTs);
          setBpField("raw_text", data.raw_text);
          setBpField("lang_detected", bpLang);
          setBpField("status", "UNPROCESSED");
          bpSheet.appendRow(newBpRow);
          bpAdded = true;
        }
      }

      if (!bpAdded && bpSheet) {
        bpSheet.appendRow([bpTs, data.raw_text, bpLang, "UNPROCESSED"]);
      }

      var bpResp = { status: "success", timestamp: bpTs };
      if (bpId) bpResp.id = bpId;
      return jsonResponse(bpResp);
    }

    if (action === "UPDATE_BRAIN_PARK") {
      var ubpSheet = ss.getSheetByName("Brain_Park");
      var matchedBp = false;
      var targetBpId = String(data.id || "").trim();
      var targetBpTs = String(data.timestamp || "").trim();
      var targetPrevText = String(
        data.prev_raw_text !== undefined ? data.prev_raw_text : (data.raw_text || "")
      ).trim();

      if (ubpSheet) {
        var bpData = ubpSheet.getDataRange().getValues();
        if (bpData.length > 1) {
          var bpHeaders = bpData[0];
          var bpIdCol = getHeaderIndex(bpHeaders, "id");
          var bpTsCol = getHeaderIndex(bpHeaders, "timestamp");
          var bpTextCol = getHeaderIndex(bpHeaders, "raw_text");
          var bpStatusCol = getHeaderIndex(bpHeaders, "status");
          if (bpTsCol === -1) bpTsCol = 0;
          if (bpTextCol === -1) bpTextCol = 1;
          if (bpStatusCol === -1) bpStatusCol = 3;

          var bpSheetTz = ss.getSpreadsheetTimeZone() || "UTC";
          var matchedBpRow = -1;

          // Pass 1: Match reliably by id when available
          if (targetBpId && bpIdCol !== -1) {
            for (var br1 = bpData.length - 1; br1 >= 1; br1--) {
              if (String(bpData[br1][bpIdCol] || "").trim() === targetBpId) {
                matchedBpRow = br1;
                break;
              }
            }
          }

          // Pass 2: Fallback match for legacy rows without id (timestamp + prev raw_text)
          if (matchedBpRow === -1 && targetPrevText) {
            var targetTsMs = targetBpTs ? Date.parse(targetBpTs) : NaN;
            for (var br2 = bpData.length - 1; br2 >= 1; br2--) {
              var rowText = String(bpData[br2][bpTextCol] || "").trim();
              if (rowText !== targetPrevText) continue;
              var rawRowTs = normalizeCellValue(bpData[br2][bpTsCol], "timestamp", bpSheetTz);
              var rowTsStr = String(rawRowTs || "").trim();
              if (!targetBpTs) {
                matchedBpRow = br2;
                break;
              }
              if (rowTsStr === targetBpTs) {
                matchedBpRow = br2;
                break;
              }
              var rowTsMs = Date.parse(rowTsStr);
              if (!isNaN(targetTsMs) && !isNaN(rowTsMs) && Math.abs(rowTsMs - targetTsMs) <= 2000) {
                matchedBpRow = br2;
                break;
              }
            }
          }

          if (matchedBpRow !== -1) {
            if (data.raw_text !== undefined) {
              var nextBpText = String(data.raw_text || "").trim();
              if (nextBpText) {
                ubpSheet.getRange(matchedBpRow + 1, bpTextCol + 1).setValue(nextBpText);
              }
            }
            if (data.status !== undefined) {
              var nextBpStatus = String(data.status || "").trim().toUpperCase();
              if (nextBpStatus === "PARKED" || nextBpStatus === "DISCARD") {
                ubpSheet.getRange(matchedBpRow + 1, bpStatusCol + 1).setValue(nextBpStatus);
              }
            }
            matchedBp = true;
          }
        }
      }

      var ubpResp = { status: "success", matched: matchedBp };
      if (targetBpId) ubpResp.id = targetBpId;
      return jsonResponse(ubpResp);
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
      var moved = updateTaskWaitingFallback(
        ss,
        String(data.task_id || "").trim(),
        "MOVE_TO_WAIT",
        data,
        nowIso
      );
      return jsonResponse({ status: "success", task_id: data.task_id, matched: moved });
    }

    if (action === "NUDGE_WAITING") {
      var targetThreadId = String(data.thread_id || data.thread_ref || "").trim();
      var targetId = String(data.id || "").trim();
      var targetTaskId = String(data.task_id || data.id || "").trim();
      var wfUpdatedAt = String(data.updated_at || nowIso).trim();
      var nextFollowupDue =
        String(data.followup_due_at || "").trim() ||
        new Date(Date.now() + FOLLOWUP_WINDOW_MS).toISOString();
      var nudgeWaitType = normalizeWaitTypeGas(data.wait_type) || "FOLLOW_UP";
      var matchedWaiting = false;

      var wfSheet = ss.getSheetByName("Waiting_For");
      if (wfSheet && (targetThreadId || targetId)) {
        var wfData = wfSheet.getDataRange().getValues();
        var wfRowIdx = findWaitingForRow(wfData, targetThreadId, targetId);
        if (wfRowIdx !== -1) {
          var wfHeaders = wfData[0];
          var wfDueCol = getHeaderIndex(wfHeaders, "followup_due_at");
          var wfNudgeCol = getHeaderIndex(wfHeaders, "nudge_count");
          var wfStatusCol = getHeaderIndex(wfHeaders, "status");
          var wfUpdatedCol = getHeaderIndex(wfHeaders, "updated_at");
          var wfTypeCol = getHeaderIndex(wfHeaders, "wait_type");
          var wfDateCol = getHeaderIndex(wfHeaders, "wait_until_date");

          var currentNudge = wfNudgeCol !== -1 ? Number(wfData[wfRowIdx][wfNudgeCol]) : 0;
          if (!isFinite(currentNudge) || currentNudge < 0) currentNudge = 0;
          var requestedNudge = Number(data.nudge_count);
          var nextNudge = Math.max(
            currentNudge + 1,
            isFinite(requestedNudge) && requestedNudge > 0 ? Math.round(requestedNudge) : 0
          );

          if (wfNudgeCol !== -1) {
            wfSheet.getRange(wfRowIdx + 1, wfNudgeCol + 1).setValue(nextNudge);
          }
          if (wfDueCol !== -1) {
            wfSheet.getRange(wfRowIdx + 1, wfDueCol + 1).setValue(nextFollowupDue);
          }
          if (wfStatusCol !== -1) {
            wfSheet.getRange(wfRowIdx + 1, wfStatusCol + 1).setValue("WAITING");
          }
          if (wfTypeCol !== -1) {
            wfSheet.getRange(wfRowIdx + 1, wfTypeCol + 1).setValue(nudgeWaitType);
          }
          if (wfDateCol !== -1 && data.wait_until_date !== undefined) {
            setDateOnlyCell(wfSheet, wfRowIdx + 1, wfDateCol + 1, data.wait_until_date);
          }
          if (wfUpdatedCol !== -1) {
            wfSheet.getRange(wfRowIdx + 1, wfUpdatedCol + 1).setValue(wfUpdatedAt);
          }
          matchedWaiting = true;
        }
      }

      if (!matchedWaiting && targetTaskId) {
        updateTaskWaitingFallback(ss, targetTaskId, "NUDGE", data, wfUpdatedAt);
      }

      return jsonResponse({
        status: "success",
        thread_id: targetThreadId || targetId,
        matched_waiting_for: matchedWaiting
      });
    }

    if (action === "UPDATE_WAITING_DATE") {
      var updThreadId = String(data.thread_id || data.thread_ref || "").trim();
      var updId = String(data.id || "").trim();
      var updTaskId = String(data.task_id || "").trim();
      var updFallbackTaskId = String(data.task_id || data.id || "").trim();
      var updUpdatedAt = String(data.updated_at || nowIso).trim();
      var updWaitDate = formatDateOnly(data.wait_until_date, ss.getSpreadsheetTimeZone() || "UTC");
      var matchedDateWf = false;
      var matchedDateTask = false;

      var dSheet = ss.getSheetByName("Waiting_For");
      if (dSheet && (updThreadId || updId)) {
        var dData = dSheet.getDataRange().getValues();
        var dRowIdx = findWaitingForRow(dData, updThreadId, updId);
        if (dRowIdx !== -1) {
          var dHeaders = dData[0];
          var dTypeCol = getHeaderIndex(dHeaders, "wait_type");
          var dDateCol = getHeaderIndex(dHeaders, "wait_until_date");
          var dStatusCol = getHeaderIndex(dHeaders, "status");
          var dDueCol = getHeaderIndex(dHeaders, "followup_due_at");
          var dUpdatedCol = getHeaderIndex(dHeaders, "updated_at");

          if (dTypeCol !== -1) {
            dSheet.getRange(dRowIdx + 1, dTypeCol + 1).setValue("WAITING_DATE");
          }
          if (dDateCol !== -1) {
            setDateOnlyCell(dSheet, dRowIdx + 1, dDateCol + 1, updWaitDate);
          }
          if (dStatusCol !== -1) {
            dSheet.getRange(dRowIdx + 1, dStatusCol + 1).setValue("WAITING");
          }
          if (dDueCol !== -1) {
            dSheet.getRange(dRowIdx + 1, dDueCol + 1).setValue("");
          }
          if (dUpdatedCol !== -1) {
            dSheet.getRange(dRowIdx + 1, dUpdatedCol + 1).setValue(updUpdatedAt);
          }
          matchedDateWf = true;
        }
      }

      if (updTaskId) {
        matchedDateTask = updateTaskWaitingFallback(ss, updTaskId, "UPDATE_DATE", {
          wait_until_date: updWaitDate
        }, updUpdatedAt);
      } else if (!matchedDateWf && updFallbackTaskId) {
        matchedDateTask = updateTaskWaitingFallback(ss, updFallbackTaskId, "UPDATE_DATE", {
          wait_until_date: updWaitDate
        }, updUpdatedAt);
      }

      return jsonResponse({
        status: "success",
        wait_type: "WAITING_DATE",
        wait_until_date: updWaitDate,
        matched_waiting_for: matchedDateWf,
        matched_task: matchedDateTask
      });
    }

    if (action === "ACTIVATE_WAITING_TASK") {
      var actThreadId = String(data.thread_id || data.thread_ref || "").trim();
      var actId = String(data.id || "").trim();
      var actTaskId = String(data.task_id || "").trim();
      var actFallbackTaskId = String(data.task_id || data.id || "").trim();
      var actUpdatedAt = String(data.updated_at || nowIso).trim();
      var matchedActWf = false;
      var matchedActTask = false;
      var createdActTask = false;

      var aWfSheet = ss.getSheetByName("Waiting_For");
      if (aWfSheet && (actThreadId || actId)) {
        var aWfData = aWfSheet.getDataRange().getValues();
        var aWfRowIdx = findWaitingForRow(aWfData, actThreadId, actId);
        if (aWfRowIdx !== -1) {
          var aWfHeaders = aWfData[0];
          var aWfStatusCol = getHeaderIndex(aWfHeaders, "status");
          var aWfUpdatedCol = getHeaderIndex(aWfHeaders, "updated_at");
          if (aWfStatusCol !== -1) {
            aWfSheet.getRange(aWfRowIdx + 1, aWfStatusCol + 1).setValue("RESOLVED");
          }
          if (aWfUpdatedCol !== -1) {
            aWfSheet.getRange(aWfRowIdx + 1, aWfUpdatedCol + 1).setValue(actUpdatedAt);
          }
          matchedActWf = true;
        }
      }

      if (actTaskId) {
        matchedActTask = updateTaskWaitingFallback(ss, actTaskId, "ACTIVATE", data, actUpdatedAt);
      } else if (actFallbackTaskId) {
        matchedActTask = updateTaskWaitingFallback(ss, actFallbackTaskId, "ACTIVATE", data, actUpdatedAt);
      }

      if (!matchedActTask && String(data.title_en || "").trim()) {
        var tSheet = ss.getSheetByName("Tasks");
        if (tSheet) {
          var tRows = tSheet.getDataRange().getValues();
          if (tRows.length >= 1) {
            var tHeaders = tRows[0];
            var newRow = new Array(tHeaders.length);
            for (var nh = 0; nh < tHeaders.length; nh++) newRow[nh] = "";
            var setField = function(name, value) {
              var idx = getHeaderIndex(tHeaders, name);
              if (idx !== -1) newRow[idx] = value;
            };
            var newId = String(data.new_task_id || ("wf_act_" + (actId || Date.now()))).trim();
            setField("id", newId);
            setField("status", "ACTIVE");
            setField("decay", "MD");
            setField("energy", "E-Low");
            setField("context", String(data.context || "#MOBILE").trim());
            setField("time_mins", 5);
            setField("burn_rate_eur_wk", 0);
            setField("days_open", 0);
            setField("project_code", "NONE");
            setField("title_en", String(data.title_en || "").trim());
            setField("title_it", String(data.title_it || data.title_en || "").trim());
            setField("title_es", String(data.title_es || data.title_en || "").trim());
            setField("title_pt", String(data.title_pt || data.title_en || "").trim());
            setField("silent_decay_en", String(data.notes || "").trim());
            setField("qual_tag", String(data.qual_tag || "Peace Protected").trim());
            setField("updated_at", actUpdatedAt);
            if (String(data.recipient || "").trim()) {
              setField("kit_json", JSON.stringify({ Contact: String(data.recipient).trim() }));
            }
            tSheet.appendRow(newRow);
            createdActTask = true;
          }
        }
      }

      if (matchedActWf && isGmailHexThreadId(actThreadId)) {
        try {
          var actWaitLabel = GmailApp.getUserLabelByName("GTD-Wait");
          if (actWaitLabel) {
            var actThread = GmailApp.getThreadById(actThreadId);
            if (actThread) {
              actThread.removeLabel(actWaitLabel);
            }
          }
        } catch (actGmailErr) {
          // Non-fatal if Gmail label scope is unavailable
        }
      }

      return jsonResponse({
        status: "success",
        matched_waiting_for: matchedActWf,
        matched_task: matchedActTask,
        created_task: createdActTask
      });
    }

    if (action === "RESOLVE_WAITING") {
      var resolveThreadId = String(data.thread_id || data.thread_ref || "").trim();
      var resolveId = String(data.id || "").trim();
      var resolveTaskId = String(data.task_id || "").trim();
      var resolveFallbackTaskId = String(data.task_id || data.id || "").trim();
      var resolvedUpdatedAt = String(data.updated_at || data.resolved_at || nowIso).trim();
      var matchedResolve = false;

      var rSheet = ss.getSheetByName("Waiting_For");
      if (rSheet && (resolveThreadId || resolveId)) {
        var rData = rSheet.getDataRange().getValues();
        var rRowIdx = findWaitingForRow(rData, resolveThreadId, resolveId);
        if (rRowIdx !== -1) {
          var rHeaders = rData[0];
          var rStatusCol = getHeaderIndex(rHeaders, "status");
          var rTypeCol = getHeaderIndex(rHeaders, "wait_type");
          var rDateCol = getHeaderIndex(rHeaders, "wait_until_date");
          var rUpdatedCol = getHeaderIndex(rHeaders, "updated_at");

          if (rStatusCol !== -1) {
            rSheet.getRange(rRowIdx + 1, rStatusCol + 1).setValue("RESOLVED");
          }
          if (rTypeCol !== -1 && data.wait_type !== undefined) {
            var resType = normalizeWaitTypeGas(data.wait_type);
            if (resType) rSheet.getRange(rRowIdx + 1, rTypeCol + 1).setValue(resType);
          }
          if (rDateCol !== -1 && data.wait_until_date !== undefined) {
            setDateOnlyCell(rSheet, rRowIdx + 1, rDateCol + 1, data.wait_until_date);
          }
          if (rUpdatedCol !== -1) {
            rSheet.getRange(rRowIdx + 1, rUpdatedCol + 1).setValue(resolvedUpdatedAt);
          }
          matchedResolve = true;
        }
      }

      if (resolveTaskId) {
        updateTaskWaitingFallback(ss, resolveTaskId, "RESOLVE", data, resolvedUpdatedAt);
      } else if (!matchedResolve && resolveFallbackTaskId) {
        updateTaskWaitingFallback(ss, resolveFallbackTaskId, "RESOLVE", data, resolvedUpdatedAt);
      }

      var labelRemoved = false;
      if (matchedResolve && isGmailHexThreadId(resolveThreadId)) {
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
        thread_id: resolveThreadId || resolveId,
        matched_waiting_for: matchedResolve,
        label_removed: labelRemoved
      });
    }

    if (action === "UPDATE_AUTOPILOT") {
      var autoSheet = ss.getSheetByName("Autopilot");
      var matchedAutopilot = false;
      var revokedWellnessLog = false;
      var targetAutoId = String(data.id || "").trim();
      if (autoSheet) {
        var aData = autoSheet.getDataRange().getValues();
        if (aData.length > 1) {
          var aHeaders = aData[0];
          var aIdCol = getHeaderIndex(aHeaders, "id");
          var aStatCol = getHeaderIndex(aHeaders, "status_value");
          var aDueCol = getHeaderIndex(aHeaders, "next_due_date");
          var aApStatusCol = getHeaderIndex(aHeaders, "autopilot_status");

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

      var shouldRevokeLog =
        data.revoke_wellness_log === true ||
        String(data.revoke_wellness_log || "").trim().toLowerCase() === "true";

      if (shouldRevokeLog && targetAutoId) {
        var revokeDate = formatDateOnly(data.revoke_date || new Date(), ROME_TZ);
        var rwApSheet = ss.getSheetByName("Wellness_Log");
        if (rwApSheet) {
          var rwApData = rwApSheet.getDataRange().getValues();
          if (rwApData.length > 1) {
            var rwApHeaders = rwApData[0];
            var rwApDateCol = getHeaderIndex(rwApHeaders, "date");
            var rwApTaskCol = getHeaderIndex(rwApHeaders, "task_id");
            var rwApActionCol = getHeaderIndex(rwApHeaders, "action_type");
            if (rwApDateCol !== -1 && rwApTaskCol !== -1 && rwApActionCol !== -1) {
              var normTargetAutoId = targetAutoId.toLowerCase();
              for (var rwi = rwApData.length - 1; rwi >= 1; rwi--) {
                var apActionType = String(rwApData[rwi][rwApActionCol] || "").trim().toUpperCase();
                if (apActionType !== "AUTOPILOT" && apActionType !== "AUTOPILOT_WIN") continue;
                var apTaskId = String(rwApData[rwi][rwApTaskCol] || "").trim().toLowerCase();
                if (apTaskId !== normTargetAutoId) continue;
                var apDateStr = formatDateOnly(rwApData[rwi][rwApDateCol], ROME_TZ);
                if (apDateStr === revokeDate) {
                  rwApSheet.deleteRow(rwi + 1);
                  revokedWellnessLog = true;
                }
              }
            }
          }
        }
      }

      return jsonResponse({
        status: "success",
        id: data.id,
        matched: matchedAutopilot,
        revoked_wellness_log: revokedWellnessLog
      });
    }

    if (action === "LOG_WELLNESS") {
      var wSheet = ss.getSheetByName("Wellness_Log");
      var logDate = formatDateOnly(data.date || new Date(), ROME_TZ);
      var logRow = [
        logDate,
        data.week_label || "W-ACTUAL",
        data.task_id || "MANUAL",
        data.action_type || "REST",
        data.qual_tag || "Peace Protected",
        data.impact_points !== undefined && data.impact_points !== "" ? data.impact_points : 1,
        data.notes || ""
      ];
      wSheet.appendRow(logRow);
      var wHeaders = wSheet.getRange(1, 1, 1, Math.max(1, wSheet.getLastColumn())).getValues()[0];
      var wDateCol = getHeaderIndex(wHeaders, "date");
      setDateOnlyCell(wSheet, wSheet.getLastRow(), wDateCol !== -1 ? wDateCol + 1 : 1, logDate);
      return jsonResponse({ status: "success", date: logDate });
    }

    if (action === "UPSERT_DAILY_FAIR_METER") {
      var fmSheet = ss.getSheetByName("Wellness_Log");
      if (!fmSheet) {
        return jsonResponse({ status: "error", message: "Missing Wellness_Log sheet." });
      }
      var targetFmDate = formatDateOnly(data.date || new Date(), ROME_TZ);
      var rawFmPoints = Number(data.impact_points);
      var fmPoints = isFinite(rawFmPoints) ? Math.max(0, Math.round(rawFmPoints)) : 0;
      var fmWeekLabel = String(data.week_label || "W-ACTUAL").trim();
      var fmNotes = data.notes !== undefined ? String(data.notes || "").trim() : "pts";
      if (!fmNotes) fmNotes = "pts";

      var fmData = fmSheet.getDataRange().getValues();
      var fmHeaders = fmData.length > 0 ? fmData[0] : [];
      var fmDateCol = getHeaderIndex(fmHeaders, "date");
      var fmWeekCol = getHeaderIndex(fmHeaders, "week_label");
      var fmTaskCol = getHeaderIndex(fmHeaders, "task_id");
      var fmActionCol = getHeaderIndex(fmHeaders, "action_type");
      var fmTagCol = getHeaderIndex(fmHeaders, "qual_tag");
      var fmPointsCol = getHeaderIndex(fmHeaders, "impact_points");
      var fmNotesCol = getHeaderIndex(fmHeaders, "notes");

      if (fmDateCol === -1) fmDateCol = 0;
      if (fmWeekCol === -1) fmWeekCol = 1;
      if (fmTaskCol === -1) fmTaskCol = 2;
      if (fmActionCol === -1) fmActionCol = 3;
      if (fmTagCol === -1) fmTagCol = 4;
      if (fmPointsCol === -1) fmPointsCol = 5;
      if (fmNotesCol === -1) fmNotesCol = 6;

      var matchedFmRow = -1;
      for (var fr = 1; fr < fmData.length; fr++) {
        var rowAction = String(fmData[fr][fmActionCol] || "").trim().toUpperCase();
        if (rowAction !== "FAIR_METER_DAY") continue;
        var rowDateStr = formatDateOnly(fmData[fr][fmDateCol], ROME_TZ);
        if (rowDateStr === targetFmDate) {
          matchedFmRow = fr;
          break;
        }
      }

      if (matchedFmRow !== -1) {
        var rowNum = matchedFmRow + 1;
        setDateOnlyCell(fmSheet, rowNum, fmDateCol + 1, targetFmDate);
        if (fmWeekLabel) {
          fmSheet.getRange(rowNum, fmWeekCol + 1).setValue(fmWeekLabel);
        }
        fmSheet.getRange(rowNum, fmTaskCol + 1).setValue("DAILY_METER");
        fmSheet.getRange(rowNum, fmActionCol + 1).setValue("FAIR_METER_DAY");
        fmSheet.getRange(rowNum, fmTagCol + 1).setValue("Daily Meter");
        fmSheet.getRange(rowNum, fmPointsCol + 1).setValue(fmPoints);
        fmSheet.getRange(rowNum, fmNotesCol + 1).setValue(fmNotes);
        return jsonResponse({
          status: "success",
          date: targetFmDate,
          impact_points: fmPoints,
          updated: true
        });
      }

      var maxCol = Math.max(
        fmHeaders.length,
        fmDateCol + 1,
        fmWeekCol + 1,
        fmTaskCol + 1,
        fmActionCol + 1,
        fmTagCol + 1,
        fmPointsCol + 1,
        fmNotesCol + 1
      );
      var newFmRow = new Array(maxCol);
      for (var fc = 0; fc < maxCol; fc++) newFmRow[fc] = "";
      newFmRow[fmDateCol] = targetFmDate;
      newFmRow[fmWeekCol] = fmWeekLabel;
      newFmRow[fmTaskCol] = "DAILY_METER";
      newFmRow[fmActionCol] = "FAIR_METER_DAY";
      newFmRow[fmTagCol] = "Daily Meter";
      newFmRow[fmPointsCol] = fmPoints;
      newFmRow[fmNotesCol] = fmNotes;
      fmSheet.appendRow(newFmRow);
      setDateOnlyCell(fmSheet, fmSheet.getLastRow(), fmDateCol + 1, targetFmDate);

      return jsonResponse({
        status: "success",
        date: targetFmDate,
        impact_points: fmPoints,
        updated: false
      });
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

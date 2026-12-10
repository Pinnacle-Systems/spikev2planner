import moment from "moment";
import { toast } from "react-toastify";
import { STYLE_TYPE_NOT_MATCHING_WARNING_MESSAGE } from "./constants";

export function adjust(color, amount) {
    return '#' + color.replace(/^#/, '').replace(/../g, color => ('0' + Math.min(255, Math.max(0, parseInt(color, 16) + amount)).toString(16)).substr(-2));
}

export const isCurrentOrderLineActive = (orderId, lineId, activeLineOrder) => {
    if (Object.keys(activeLineOrder).length === 0) return false
    return ((parseInt(orderId) === parseInt(activeLineOrder?.orderId)) && (parseInt(lineId) === parseInt(activeLineOrder?.lineId)))
}
export const isCurrentOrderActive = (orderId, activeLineOrder) => {
    return (parseInt(orderId) === parseInt(activeLineOrder?.orderId))
}

export const getTotalPcsInLineOrder = (orders, currentOrder) => {
    let totalPcs = 0;
    const currentUpdateOrderDetails = orders.find(o => parseInt(o.id) === parseInt(currentOrder.id))
    currentUpdateOrderDetails?.lines.forEach(element => {
        totalPcs += parseInt(element.pcs)
    });
    return totalPcs
}

export const getTotalPcsInLineOrderExceptCurrentLine = (orders, currentOrder, currentLine) => {
    let totalPcs = 0;
    const currentUpdateOrderDetails = orders.find(o => parseInt(o.id) === parseInt(currentOrder.id))
    currentUpdateOrderDetails?.lines.filter(line => parseInt(line.id) !== parseInt(currentLine)).forEach(element => {
        totalPcs += parseInt(element.pcs)
    });
    return totalPcs
}

export function getCurrentLine(orders, order, line) {
    const currentOrder = findItem(orders, order.id);
    return currentOrder?.lines ? findItem(currentOrder.lines, line.id) : null
}

export function getBalancePcs(orderQuantity, totalSplitedPcs) {
    return orderQuantity - totalSplitedPcs
}

// ---- Allocation segments ----------------------------------------------------------------
// An order can have several schedule strips ("segments") on the same line, one per date range.
// Saved segments are identified by their OrderLines id, new ones by a temporary key.
export const newSegmentKey = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const segmentKeyOf = (segment) => {
    if (!segment) return null;
    if (segment.ordersLineId !== undefined && segment.ordersLineId !== null) return `s${segment.ordersLineId}`;
    return segment.tempKey || null;
};

export const findSegment = (order, lineId, segmentKey) => {
    const segments = order?.lines || [];
    if (segmentKey) {
        const byKey = segments.find(segment => segmentKeyOf(segment) === segmentKey);
        if (byKey) return byKey;
    }
    return segments.find(segment => parseInt(segment.id) === parseInt(lineId));
};

// Pcs already allocated to an order across all its segments (optionally leaving one segment out)
export const getAllocatedQty = (order, exceptSegmentKey = null) =>
    (order?.lines || []).reduce((sum, segment) =>
        (exceptSegmentKey && segmentKeyOf(segment) === exceptSegmentKey) ? sum : sum + (parseFloat(segment.pcs) || 0), 0);

// Remaining Qty = Original Order Qty - Total Previously Allocated Qty
export const getRemainingQty = (order, exceptSegmentKey = null) =>
    Math.max(0, (parseFloat(order?.quantity) || 0) - getAllocatedQty(order, exceptSegmentKey));

export const segmentCoversDate = (segment, date) => {
    const start = getDateFromDateTimeFormat(segment?.startDate);
    const end = getDateFromDateTimeFormat(segment?.endDate);
    const day = getDateFromDateTimeFormat(date);
    return Boolean(start && end && day && day >= start && day <= end);
};

export const segmentsOverlap = (a, b) => {
    const aStart = getDateFromDateTimeFormat(a?.startDate);
    const aEnd = getDateFromDateTimeFormat(a?.endDate);
    const bStart = getDateFromDateTimeFormat(b?.startDate);
    const bEnd = getDateFromDateTimeFormat(b?.endDate);
    if (!(aStart && aEnd && bStart && bEnd)) return false;
    return aStart <= bEnd && bStart <= aEnd;
};

// Pcs of every learning-curve day = Max Capacity x Learning Curve (%) / 100,
// never more than what is still unallocated (so the last day only takes the remaining pcs)
export const getLearningCurveRowPcs = (items, available = Infinity, fallbackCapacity = 0) => {
    let left = Math.max(0, parseFloat(available));
    if (isNaN(left)) left = 0;
    return (items || []).map(item => {
        const percentage = parseFloat(item?.percentage);
        const rowCapacity = parseFloat(item?.maxCapacity) > 0 ? parseFloat(item.maxCapacity) : fallbackCapacity;
        const rawPcs = (isNaN(percentage) || percentage <= 0) ? 0 : Math.round((percentage * rowCapacity) / 100);
        const pcs = Math.min(rawPcs, left);
        left -= pcs;
        return pcs;
    });
};

// Places (or replaces) ONE segment of an order on a line and pushes every segment that now overlaps
// it on the same line to the next free day. `segmentKey` says which segment is being edited/moved;
// without a match a new segment is added, so an order can hold many segments on one line.
function placeSegment(orders, orderId, line, pcs, days, startDate, endDate, holidays, segmentKey, learningCurveItems) {
    const orderObj = findItem(orders, orderId);
    if (!orderObj) return;
    const segments = orderObj.lines || (orderObj.lines = []);
    const index = segmentKey
        ? segments.findIndex(segment => segmentKeyOf(segment) === segmentKey)
        : segments.findIndex(segment => parseInt(segment.id) === parseInt(line.id));
    const previous = index !== -1 ? segments[index] : null;
    if (index !== -1) segments.splice(index, 1);
    if (!(pcs > 0)) return;

    const placed = {
        ordersLineId: previous?.ordersLineId,
        Line: line,
        id: line.id,
        lineId: line.id,
        pcs: pcs,
        startDate: getDateFromDateTimeFormat(startDate),
        endDate: getDateFromDateTimeFormat(endDate),
        days: days,
        learningCurveItems: learningCurveItems || previous?.learningCurveItems || [],
        capacity: line.capacity,
        efficiency: line.efficiency
    };
    if (placed.ordersLineId === undefined || placed.ordersLineId === null) {
        placed.tempKey = previous?.tempKey || segmentKey || newSegmentKey();
    }
    segments.push(placed);
    const placedKey = segmentKeyOf(placed);

    orders.forEach(otherOrder => {
        [...(otherOrder.lines || [])].forEach(otherSegment => {
            if (parseInt(otherSegment.id) !== parseInt(line.id)) return;
            if (parseInt(otherOrder.id) === parseInt(orderId) && segmentKeyOf(otherSegment) === placedKey) return;
            if (!segmentsOverlap(placed, otherSegment)) return;
            const nextStart = new Date(placed.endDate);
            nextStart.setDate(nextStart.getDate() + 1);
            const otherDays = findDays(otherSegment.pcs || 0, otherSegment);
            const otherEnd = findEndDate(nextStart, otherDays, holidays);
            placeSegment(orders, otherOrder.id, line, otherSegment.pcs, otherDays, nextStart, otherEnd, holidays, segmentKeyOf(otherSegment));
        });
    });
}

export const orderAssignment = (orders, setOrders, order, line, pcs, days, startDate, endDate, holidays, segmentKey = null, learningCurveItems = null) => {
    const newOrders = structuredClone(orders);
    placeSegment(newOrders, order.id, line, pcs, days, startDate, endDate, holidays, segmentKey, learningCurveItems);
    setOrders(newOrders);
}

export const getDateFromDateTimeFormat = (date) => {
    if (!date) return "";
    if (typeof date === 'string') {
        const datePart = date.split('T')[0];
        if (/^\d{4}-\d{2}-\d{2}$/.test(datePart)) {
            return datePart;
        }
    }
    if (date instanceof Date) {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    return moment.utc(date).format("YYYY-MM-DD");
};
export const getYearMonthFromDateTimeFormat = (date) => moment.utc(date).format("YYYY-MM");
export const getYearFromDateTimeFormat = (date) => moment.utc(date).format("YYYY");
export const getDateFromDateTimeFormatToDisplay = (date) => moment.utc(date).format("DD-MM-YYYY");


export const getEndDate = (startDate, days) => {
    const endDate = new Date(startDate);
    endDate.setDate(endDate.getDate() + days - 1)
    return endDate
}

export const findDays = (pcs, line) => {
    const learningCurveItems = line?.learningCurveItems || [];
    if (learningCurveItems.length === 0) return 0;
    let days = 0;
    let allocatablePcs = 0;
    for (let i = 0; i < learningCurveItems.length; i++) {
        allocatablePcs += getCurrentCapacity(parseInt(learningCurveItems[i]?.percentage || 0), learningCurveItems[i]?.maxCapacity || line.capacity);
        days++;
    }
    days += Math.ceil((pcs - allocatablePcs) / getCurrentCapacity(parseInt(learningCurveItems[learningCurveItems.length - 1]?.percentage), learningCurveItems[learningCurveItems.length - 1]?.maxCapacity || line.capacity));
    return days
}
export const findPcs = (targetDays, line) => {
    const learningCurveItems = line?.learningCurveItems || [];
    if (learningCurveItems.length === 0) return 0;
    let days = 0;
    let allocatablePcs = 0;
    for (let i = 0; i < learningCurveItems.length; i++) {
        allocatablePcs += getCurrentCapacity(parseInt(learningCurveItems[i]?.percentage || 0), learningCurveItems[i]?.maxCapacity || line.capacity);
        days++;
    }
    return allocatablePcs
}

export function getCurrentCapacity(efficiency, capacity) {
    return (parseInt(efficiency) * parseInt(capacity)) / 100;
}

export function endDateLoopFinder(startDate, endDate, holidays) {
    let nationalDays = 0;
    let localStartDate = new Date(startDate);
    let localEndDate = new Date(endDate);
    while (findNationalHolidaysBetweenDates(localStartDate, localEndDate, holidays) > nationalDays) {
        nationalDays = findNationalHolidaysBetweenDates(localStartDate, localEndDate, holidays)
        localEndDate.setDate(new Date(endDate).getDate() + nationalDays)
    }
    return localEndDate
}

export function findEndDate(startDate, days, holidays) {
    let localStartDate = new Date(startDate);
    let localEndDate = new Date(startDate);
    localEndDate.setDate(localEndDate.getDate() + (days - 1));
    let nationalDays = findNationalHolidaysBetweenDates(localStartDate, localEndDate, holidays)
    if (nationalDays === 0) {
        return localEndDate
    }
    localEndDate.setDate(localEndDate.getDate() + 1)
    return findEndDate(localEndDate, nationalDays, holidays);
}


const findItem = (itemArray, itemId) => {
    return itemArray.find(item => parseInt(item.id) === parseInt(itemId))
}

export function findNationalHolidaysBetweenDates(start, end, holidays) {
    const allDates = getDateArray(start, end);
    return allDates.filter(date => isNationalHoliday(date, holidays)).length
}



export function findSundaysBetweenDates(start, end) {
    const allDates = getDateArray(start, end);
    return allDates.filter(date => isSunday(date)).length
}

export function isSameDay(d1, d2) {
    return getDateFromDateTimeFormat(d1) === getDateFromDateTimeFormat(d2);
}
export function isDateBetweenDates(d1, d2, findDate) {
    let startDate = new Date(d1);
    let endDate = new Date(d2);
    let findingDate = new Date(findDate);
    if (isSameDay(findingDate, startDate) || isSameDay(findingDate, endDate)) return true
    return (startDate < findingDate) && (findingDate < endDate)
}

export const getDateArray = function (start, end) {
    let arr = [];
    let dt = new Date(start);
    end = new Date(end);
    end.setHours(23, 59, 59, 99)
    while (dt <= end) {
        arr.push(new Date(dt));
        dt.setDate(dt.getDate() + 1);
    }
    return arr;
}
export function findHolidaysBetweenDates(start, end, holidays) {
    const allDates = getDateArray(start, end);
    return allDates.filter(date => isHoliday(date, holidays)).length
}

export function findWorkingDaysBetweenDates(start, end, holidays) {
    const allDates = getDateArray(start, end);
    return allDates.filter(date => !isNationalHoliday(date, holidays))
}

export function isSunday(date) {
    return new Date(date).getDay() === 0
}

export function isNationalHoliday(date, holidays) {
    return isSunday(date) || isHoliday(date, holidays)
}

export function isHoliday(date, holidays) {
    return holidays.find(holiday => isSameDay(holiday.date, date))
}

export function arrayCounter(arr) {
    const counts = {};
    for (const num of arr) {
        counts[num] = counts[num] ? counts[num] + 1 : 1;
    }
    return counts
}

export function getWeekDays(currentMonthDays) {
    return Object.keys(arrayCounter(currentMonthDays.map(date => moment.utc(date).format('W'))))
}

export function sortWeekDaysIfLastWeek(currentMonthDays) {
    let weekArray = getWeekDays(currentMonthDays)
    if (weekArray.includes("52") && weekArray.includes("1")) {
        weekArray = [...weekArray.filter(week => parseInt(week) >= 42), ...weekArray.filter(week => parseInt(week) >= 1 && parseInt(week) <= 10)]
        weekArray = [...new Set(weekArray)]
    }
    return weekArray
}

export const getWeeksInMonth = (month) => {
    let dateObj = new Date(month);
    const currentYear = dateObj.getFullYear();
    const currentMonth = dateObj.getMonth();
    const firstDay = new Date(currentYear, currentMonth, 1);
    const lastDay = new Date(currentYear, currentMonth + 1, 0);
    const allDays = getDateArray(firstDay, lastDay);

    const weekKeys = sortWeekDaysIfLastWeek(allDays);
    return weekKeys.map((weekKey, index) => {
        // Find a representative date in this week from the month
        const sampleDay = allDays.find(d => moment.utc(d).format('W') === weekKey);

        // Generate the full 7-day ISO week (Monday to Sunday)
        const weekStart = moment.utc(sampleDay).startOf('isoWeek');
        const weekEnd = moment.utc(sampleDay).endOf('isoWeek');
        const fullWeekDays = getDateArray(weekStart.toDate(), weekEnd.toDate());

        const startDayText = weekStart.format('D MMM');
        const endDayText = weekEnd.format('D MMM');

        return {
            weekKey,
            index,
            label: `Week ${weekKey}: ${startDayText} – ${endDayText}`,
            shortLabel: `W${weekKey} (${weekStart.format('D')}–${weekEnd.format('D')})`,
            days: fullWeekDays,
            startDate: fullWeekDays[0],
            endDate: fullWeekDays[fullWeekDays.length - 1]
        };
    });
};

export function styleTypeMatchingWarningMessage(line, order) {
    console.log({
        line,
        order
    }, "styleTypeMatchingWarningMessage")
    if (line?.styleType !== order?.styleType) {
        toast.warning(STYLE_TYPE_NOT_MATCHING_WARNING_MESSAGE)
        return false
    }
    return true
}

export const isDateInPreviousWeek = (date) => {
    if (!date) return false;
    const startOfCurrentWeek = moment().startOf('isoWeek').format('YYYY-MM-DD');
    const targetDate = getDateFromDateTimeFormat(date);
    return moment(targetDate).isBefore(startOfCurrentWeek, 'day');
};

export const getDaysUntilDelivery = (dDate, fromDate = null) => {
    if (!dDate) return null;
    const delivery = moment.utc(dDate).startOf('day');
    const baseDate = fromDate ? moment.utc(fromDate).startOf('day') : moment().startOf('day');
    return delivery.diff(baseDate, 'days');
};
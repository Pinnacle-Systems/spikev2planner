import { PrismaClient } from '@prisma/client'
import { NoRecordFound } from '../configs/Responses.js';
import { read, utils } from "xlsx";
import { getOrdersFromErp, importOrders, importProduction, replanOrder } from '../queries/orders.js';
import { fetchProductionDataFromErp, fetchRawMaterialDataFromErp } from '../queries/production.js';
import { getDateFromDateTimeFormat } from '../utils/dateHelper.js';
import { groupByPropertyToArr, groupByPropertyToObj } from '../utils/helper.js';
import moment from "moment";
import { getConnection } from '../utils/db.connection.js';

const prisma = new PrismaClient()


const getDateFromDateTime = (dateTime) => moment.utc(dateTime).format("DD-MM-YYYY")

function manualFilterSearchData(dDate, data, orderDate) {
    return (data || [])?.filter(item =>
        (dDate ? String(getDateFromDateTime(item.dDate)).includes(dDate.trim()) : true) &&
        (orderDate ? String(getDateFromDateTime(item.createdAt)).includes(orderDate.trim()) : true)
    )
}

async function get(req) {
    const { lines, isGetOrdersFromERP, startDate, endDate, isGetProductionDataFromErp, pagination, currentPageNumber, dataPerPage,

        searchOrderNo,
        searchStyleNo,
        searchStyleItem,
        searchDeliveryDate,
        searchOrderDate,
        searchBuyerName,
        searchQty
    } = req.query;
    if (isGetOrdersFromERP) {
        if (!startDate || !endDate) return { statusCode: 1, message: "Start Date and End Date Mandatory...!!!" }
        await getOrdersFromErp(startDate, endDate)
    }
    if (isGetProductionDataFromErp) {
        await fetchRawMaterialDataFromErp()
        await fetchProductionDataFromErp()
    }
    let data = await prisma.orders.findMany({
        where: {
            lines: lines ?
                (JSON.parse(lines)
                    ?
                    { some: {} }
                    :
                    { none: {} })
                :
                undefined
        },
        include: {
            Orders: { select: { id: true } },
            PrevOrder: {
                select: {
                    id: true
                }
            },
            lines: {
                orderBy: [{ startDate: 'asc' }, { id: 'asc' }],
                include: {
                    learningCurveItems: true,
                    Line: {
                        select: {
                            name: true,
                            unitId: true,
                            capacity: true,
                            Unit: {
                                select: {
                                    name: true
                                }
                            }
                        }
                    },
                }
            },
            _count: {
                select: {
                    lines: true
                }
            }
        }
    });
    const sizeColorWiseDetails = await prisma.$queryRaw`
    select * from ProductionDetails
    `
    const sizeColorMap = groupByPropertyToArr(sizeColorWiseDetails, 'orderNo');
    const timeAndActionDetails = await prisma.$queryRaw`
    select * from timeAndAction;
    `
    const timeAndActionMap = groupByPropertyToObj(timeAndActionDetails, 'orderNo');
    let out = [];
    let totalCount;

    for (let index = 0; index < data.length; index++) {
        const i = data[index];
        const productionDetailsDateWise = await prisma.$queryRaw`
        select DATE_FORMAT(date,'%d-%m-%Y') as date,orderNo,line, sum(qty) as qty 
        from ProductionDetails
        where orderNo = ${i.orderNo} and date > ${i.createdAt}
        group by date, orderNo, line
        `;
        let newItem = { ...i };
        newItem['lines'] = newItem['lines'].map(i => ({ ...i, ordersLineId: i.id }))
        // Allocation figures come from the saved OrderLines records: Remaining = Original Qty - Allocated Qty
        newItem['allocatedQty'] = newItem['lines'].reduce((a, c) => a + (parseInt(c.pcs) || 0), 0);
        newItem['remainingQty'] = Math.max(0, (newItem.quantity || 0) - newItem['allocatedQty']);
        let orderDetails = sizeColorMap.get(i.orderNo);
        newItem['lineWiseProductionData'] = orderDetails;
        newItem['productionDetailsDateWise'] = productionDetailsDateWise;
        newItem["productionQty"] = productionDetailsDateWise.reduce((a, c) => a + parseFloat(c.qty), 0);
        newItem["balanceQty"] = (newItem.quantity - newItem.productionQty)
        newItem["isReplanned"] = i.Orders ? true : false;
        newItem["timeAndAction"] = timeAndActionMap.get(i.orderNo);
        out.push(newItem);
    }

    if (pagination) {

        out = manualFilterSearchData(searchDeliveryDate, out, searchOrderDate)
        out = out.filter((item) =>
            (!searchOrderNo ||
                item.orderNo?.toLowerCase().includes(searchOrderNo.toLowerCase())) &&
            (!searchStyleNo ||
                item.style?.toLowerCase().includes(searchStyleNo.toLowerCase())) &&
            (!searchStyleItem ||
                item.styleItem?.toLowerCase().includes(searchStyleItem.toLowerCase())) &&
            (!searchBuyerName ||
                item.buyer?.toLowerCase().includes(searchBuyerName.toLowerCase())) &&
            (!searchQty ||
                item.quantity?.toString().toLowerCase().includes(searchQty.toString().toLowerCase()))
        );
        if (pagination) {
            totalCount = out.length;
            out = out.slice((parseInt(currentPageNumber) - 1) * parseInt(dataPerPage), parseInt(currentPageNumber) * parseInt(dataPerPage));
        }
    }


    return { statusCode: 0, data: out, totalCount };
}


async function getOne(id) {
    console.log(id, "idddddd")
    const data = await prisma.orders.findUnique({
        where: {
            id: parseInt(id)
        },
        include: {
            OrderSizeColorWiseDetails: true
        }
    })
    console.log(data, "datadata")
    data["OrderSizeColorWiseDetails"] = await prisma.$queryRaw`
    select orders.orderno as orderNo, det.size, det.color, det.qty as qty, coalesce(sum(productionDetails.qty),0) as productionQty, 
    det.qty - coalesce(sum(productionDetails.qty),0) as balanceQty
from OrderSizeColorWiseDetails det
join orders on orders.id = det.ordersId
left join productionDetails on productionDetails.orderno = orders.orderNo and productionDetails.size = det.size and productionDetails.color = det.color
where orders.id = ${id}
group by orders.orderno, det.size, det.color,det.qty
    `
    if (!data) return NoRecordFound("orders");
    return { statusCode: 0, data };
}

async function getSearch(req) {
    const { searchKey } = req.params
    const { companyId, active } = req.query
    const data = await prisma.orders.findMany({
        where: {
            state: {
                country: {
                    companyId: companyId ? parseInt(companyId) : undefined,
                },
            },
            active: active ? Boolean(active) : undefined,
            OR: [
                {
                    name: {
                        contains: searchKey,
                    },
                },
                {
                    code: {
                        contains: searchKey,
                    },
                },
                {
                    state: {
                        name: {
                            contains: searchKey
                        },
                    }
                }
            ],
        },
        select: {
            name: true, code: true, active: true, id: true,
            state: {
                select: {
                    name: true,
                    country: {
                        select: {
                            name: true
                        }
                    }
                }
            }
        }
    })
    return { statusCode: 0, data: data };
}


async function create(body) {
    const { orderNo, buyer, dDate, style, quantity, sam, styleType } = await body
    const data = await prisma.orders.create({
        data: {
            orderNo, buyer, dDate: dDate ? new Date(dDate) : undefined, style, quantity: quantity ? parseInt(quantity) : undefined, sam,
            styleType
        },
    });
    return { statusCode: 0, data };
}

export async function excelImport(req) {
    const { importType } = req.body;
    let file = new Uint8Array(req.file.buffer)
    let workbook = read(file, { type: "array" });
    var sheet_name_list = workbook.SheetNames;
    const importedData = utils.sheet_to_json(workbook.Sheets[sheet_name_list[0]]);
    if (importType === "order") {
        await importOrders(importedData)
        return { statusCode: 0 }
    }
    if (importType === "production") {
        await importProduction(importedData)
        return { statusCode: 0 }
    }
}

async function update(id, body) {
    const { orderNo, buyer, dDate, style, quantity, sam, styleType, isReplanOrder } = await body
    const dataFound = await prisma.orders.findUnique({
        where: {
            id: parseInt(id)
        }
    })
    if (!dataFound) return NoRecordFound("orders");
    if (isReplanOrder) {
        const data = await replanOrder(id)
        return { statusCode: 0, data }
    }
    const data = await prisma.orders.update({
        where: {
            id: parseInt(id),
        },
        data: {
            orderNo, buyer, dDate: dDate ? new Date(dDate) : undefined, style, quantity: quantity ? parseInt(quantity) : undefined, sam, styleType
        },
    })
    return { statusCode: 0, data };
};

async function updateMany(req) {

    const { orders } = await req.body

    // console.log(orders, "orders")

    await prisma.$transaction(async (tx) => {
        for (let index = 0; index < orders.length; index++) {
            const order = orders[index];
            const data = await tx.orders.findUnique({
                where: {
                    id: parseInt(order.id),
                },
                include: {
                    Orders: { select: { id: true } }
                }
            })
            // Style Master is the source of truth for Max Capacity of a learning-curve day
            const styleIds = [...new Set((order.lines || []).flatMap(line => (line?.learningCurveItems || []).map(item => parseInt(item?.styleId)).filter(Number.isInteger)))];
            const styleCapacity = new Map((styleIds.length ? await tx.style.findMany({ where: { id: { in: styleIds } } }) : []).map(style => [style.id, style.maxCapacity]));
            const parseDateToDbDate = (val) => {
                if (!val) return null;
                if (typeof val === 'string') {
                    const dateStr = val.split('T')[0];
                    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
                        return new Date(dateStr);
                    }
                }
                return new Date(val);
            };

            if (data.Orders) {
                let orderLines = order.lines.filter(i => i.id);
                for (let index = 0; index < orderLines.length; index++) {
                    const orderLine = orderLines[index];
                    const oldOrderLine = await tx.orderLines.findUnique({ where: { id: parseInt(orderLine.ordersLineId) } });
                    if (oldOrderLine.pcs !== parseInt(orderLine.pcs)) continue;
                    const oldStartStr = getDateFromDateTimeFormat(oldOrderLine.startDate);
                    const newStartStr = typeof orderLine.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(orderLine.startDate.split('T')[0])
                        ? orderLine.startDate.split('T')[0]
                        : getDateFromDateTimeFormat(new Date(orderLine.startDate));
                    if (oldStartStr !== newStartStr) continue;
                    await tx.orderLines.update({
                        where: {
                            id: parseInt(orderLine.ordersLineId)
                        },
                        data: {
                            endDate: parseDateToDbDate(orderLine.endDate)
                        }
                    })
                }
            } else {
                const newLines = order.lines || [];

                // Never allocate more than the order quantity (an order already over its quantity, e.g. after an ERP
                // amendment, may only stay as it is or come down)
                const newAllocatedQty = newLines.reduce((a, c) => a + (parseInt(c.pcs) || 0), 0);
                const savedAllocation = await tx.orderLines.aggregate({ where: { ordersId: parseInt(order.id) }, _sum: { pcs: true } });
                const savedAllocatedQty = savedAllocation?._sum?.pcs || 0;
                if (newAllocatedQty > (data.quantity || 0) && newAllocatedQty > savedAllocatedQty) {
                    throw new Error(`Order ${data.orderNo}: allocated qty (${newAllocatedQty}) cannot exceed the order qty (${data.quantity || 0})`);
                }

                // One order cannot be planned twice on the same line for the same dates (duplicate allocation)
                const strips = newLines
                    .map(line => ({ lineId: parseInt(line.id), start: parseDateToDbDate(line.startDate)?.getTime(), end: parseDateToDbDate(line.endDate)?.getTime() }))
                    .sort((a, b) => a.lineId - b.lineId || a.start - b.start);
                for (let i = 1; i < strips.length; i++) {
                    if (strips[i].lineId === strips[i - 1].lineId && strips[i].start <= strips[i - 1].end) {
                        throw new Error(`Order ${data.orderNo}: overlapping allocations on the same line`);
                    }
                }

                await tx.orders.update({
                    where: {
                        id: parseInt(order.id),
                    },
                    data: {
                        lines: {
                            deleteMany: {},
                            create: order.lines.map(line => {
                                return {
                                    lineId: parseInt(line.id), pcs: parseInt(line.pcs), startDate: parseDateToDbDate(line.startDate),
                                    endDate: parseDateToDbDate(line.endDate), days: parseInt(line.days),
                                    efficiency: parseFloat(line.efficiency || 0),
                                    capacity: parseFloat(line.capacity || 0),
                                    learningCurveItems: {
                                        create: (line?.learningCurveItems || []).map(orderLine => {
                                            const styleId = parseInt(orderLine.styleId);
                                            const hasStyle = styleCapacity.has(styleId);
                                            return {
                                                percentage: parseFloat(orderLine.percentage || 0),
                                                styleId: hasStyle ? styleId : null,
                                                maxCapacity: hasStyle ? styleCapacity.get(styleId) : null,
                                            };
                                        })
                                    }
                                }
                            }),
                        },
                    }
                })
            }
        }
    })
    return { statusCode: 0, data: "Updated Successfull" };
};

async function remove(id) {
    let connection;
    let orderData;
    let oracleDeleted = false;

    try {
        connection = await getConnection();

        // 1. Get order details before deleting
        orderData = await prisma.orders.findUnique({
            where: {
                id: parseInt(id)
            },
            include: {
                OrderSizeColorWiseDetails: true
            }
        });

        if (!orderData) {
            throw new Error("Order not found");
        }
        console.log(orderData, "orderData")

        // 2. Delete from Oracle
        const sqlQuery = `
            DELETE FROM GTNORDERENTRYLP
            WHERE ORDERNO = :b1
              AND COLOR = :b2
              AND STYLENAME = :b3
              AND SIZES = :b4
        `;

        for (const order of orderData.OrderSizeColorWiseDetails) {
            await connection.execute(sqlQuery, {
                b1: orderData.orderNo,
                b2: order.color,
                b3: orderData.styleItem,
                b4: order.size
            });
        }

        // 3. Commit Oracle deletion
        await connection.commit();
        oracleDeleted = true;

        // 4. Delete from Prisma
        const data = await prisma.orders.delete({
            where: {
                id: parseInt(id)
            }
        });

        return { statusCode: 0, data };

    } catch (error) {

        console.error("Error deleting order:", error);



        throw error;

    } finally {
        if (connection) {
            await connection.close();
        }
    }
}

export {
    get,
    getOne,
    getSearch,
    create,
    update,
    updateMany,
    remove
}

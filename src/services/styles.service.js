import { NoRecordFound } from '../configs/Responses.js';
import { prisma } from '../lib/prisma.js';

function toMaxCapacity(value) {
    const num = Number(value);
    if (!Number.isInteger(num) || num <= 0) {
        throw new Error("Max Capacity must be a whole number greater than 0");
    }
    return num;
}

function toName(value) {
    const name = typeof value === "string" ? value.trim() : "";
    if (!name) throw new Error("Name is required");
    return name;
}

async function get(req) {
    const { active } = req.query
    const data = await prisma.style.findMany({
        where: {
            active: active ? Boolean(active) : undefined,
        },
        orderBy: { id: "asc" },
    });
    return { statusCode: 0, data };
}

async function getOne(id) {
    const data = await prisma.style.findUnique({
        where: {
            id: parseInt(id)
        }
    })
    if (!data) return NoRecordFound("Style");
    return { statusCode: 0, data };
}

async function getSearch(req) {
    const { active } = req.query
    const { searchKey } = req.params
    const maxCapacity = parseInt(searchKey);
    const data = await prisma.style.findMany({
        where: {
            active: active ? Boolean(active) : undefined,
            OR: [
                {
                    name: {
                        contains: searchKey,
                    },
                },
                ...(Number.isNaN(maxCapacity) ? [] : [{ maxCapacity }]),
            ],
        },
        orderBy: { id: "asc" },
    })
    return { statusCode: 0, data: data };
}

async function create(body) {
    const { name, maxCapacity, active } = await body
    const data = await prisma.style.create({
        data: {
            name: toName(name),
            maxCapacity: toMaxCapacity(maxCapacity),
            active: active === undefined ? true : Boolean(active),
        },
    });
    return { statusCode: 0, data };
}

async function update(id, body) {
    const { name, maxCapacity, active } = await body
    const dataFound = await prisma.style.findUnique({
        where: {
            id: parseInt(id)
        }
    })
    if (!dataFound) return NoRecordFound("Style");
    const data = await prisma.style.update({
        where: {
            id: parseInt(id),
        },
        data: {
            name: toName(name),
            maxCapacity: toMaxCapacity(maxCapacity),
            active: active === undefined ? dataFound.active : Boolean(active),
        },
    })
    return { statusCode: 0, data };
};

async function remove(id) {
    const data = await prisma.style.delete({
        where: {
            id: parseInt(id)
        },
    })
    return { statusCode: 0, data };
}

export {
    get,
    getOne,
    getSearch,
    create,
    update,
    remove
}

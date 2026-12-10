import { useEffect, useState, useCallback } from "react";
import {
  useGetStyleQuery,
  useGetStyleByIdQuery,
  useAddStyleMutation,
  useUpdateStyleMutation,
  useDeleteStyleMutation,
} from "../../../redux/services/StyleMasterService";
import { ToggleButton, ReusableTable, TextInputNew1 } from "../../../Inputs";
import { statusDropdown } from "../../../utils/DropdownData";
import { Check, Power } from "lucide-react";
import Modal from "../../../UiComponents/Modal";
import Swal from "sweetalert2";
import useInvalidateTags from "../../../CustomHooks/useInvalidateTags";
import { useFormKeyboardNavigation } from "../../../CustomHooks/useFormKeyboardNavigation";
import MasterPageLayout from "../MasterPageLayout";

// Max Capacity is a whole number: block sign, exponent and decimal characters.
const blockNonDigitKeys = (e) => {
  if (["-", "+", "e", "E", "."].includes(e.key)) e.preventDefault();
};

export default function Form({ onSuccess, onClose } = {}) {
  const [readOnly, setReadOnly] = useState(false);
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [maxCapacity, setMaxCapacity] = useState("");
  const [active, setActive] = useState(true);
  const [form, setForm] = useState(false);
  const [searchValue, setSearchValue] = useState("");

  const { data: allData } = useGetStyleQuery({ searchParams: searchValue });
  const {
    data: singleData,
    isFetching: isSingleFetching,
    isLoading: isSingleLoading,
  } = useGetStyleByIdQuery(id, { skip: !id });

  const [addData] = useAddStyleMutation();
  const [updateData] = useUpdateStyleMutation();
  const [removeData] = useDeleteStyleMutation();
  const [dispatchInvalidate] = useInvalidateTags();

  const { refs, handlers } = useFormKeyboardNavigation();
  const {
    firstInputRef: nameRef,
    toggleButtonRef,
    saveCloseButtonRef,
    saveNewButtonRef,
  } = refs;

  const syncFormWithDb = useCallback(
    (data) => {
      if (!id) {
        setName("");
        setMaxCapacity("");
        setActive(true);
      } else {
        setName(data?.name || "");
        setMaxCapacity(data?.maxCapacity ?? "");
        setActive(data?.active ?? false);
      }
    },
    [id]
  );

  useEffect(() => {
    syncFormWithDb(singleData?.data);
  }, [isSingleFetching, isSingleLoading, id, syncFormWithDb, singleData]);

  const data = { name, maxCapacity, active, id };

  const validateData = (data) => {
    if (!data.name?.trim()) return false;
    if (data.maxCapacity === "" || data.maxCapacity === null || data.maxCapacity === undefined) return false;
    return true;
  };

  const handleSubmitCustom = async (callback, data, text, nextProcess) => {
    try {
      const returnData = await callback(data).unwrap();
      if (returnData?.statusCode === 1) {
        await Swal.fire({
          icon: "error",
          text: returnData?.message || "Something went wrong!",
          didClose: () => {
            nameRef?.current?.focus();
          },
        });
        return;
      }
      dispatchInvalidate();
      if (onSuccess) {
        // Opened from another screen (e.g. "+ Add New Style" in a dropdown): hand back the new id
        onSuccess(returnData.data.id);
        return;
      }
      await Swal.fire({
        title: text + "  " + "Successfully",
        icon: "success",
      });
      if (nextProcess == "new") {
        onNew();
      } else {
        setForm(false);
        setId("");
      }
    } catch (error) {
      await Swal.fire({
        icon: "error",
        text: error.data?.message || "Something went wrong!",
        didClose: () => {
          nameRef?.current?.focus();
        },
      });
    }
  };

  const saveData = (nextProcess) => {
    const upperName = name.trim().toUpperCase();
    const finalData = { ...data, name: upperName };

    if (!validateData(finalData)) {
      Swal.fire({
        title: "Please fill all required fields...!",
        icon: "error",
        didClose: () => {
          nameRef?.current?.focus();
        },
      });
      return;
    }

    const capacity = Number(maxCapacity);
    if (!Number.isInteger(capacity) || capacity <= 0) {
      Swal.fire({
        title: "Max Capacity must be a whole number greater than 0",
        icon: "error",
      });
      return;
    }
    finalData.maxCapacity = capacity;

    let foundItem;
    if (id) {
      foundItem = allData?.data?.filter((i) => i.id != id)?.some((item) => item.name.toUpperCase() === upperName);
    } else {
      foundItem = allData?.data?.some((item) => item.name.toUpperCase() === upperName);
    }
    if (foundItem) {
      Swal.fire({
        text: "The Style Name already exists.",
        icon: "warning",
        didClose: () => {
          nameRef?.current?.focus();
        },
      });
      return false;
    }
    if (id) {
      if (!window.confirm("Are you sure update the details ...?")) {
        return;
      }
      handleSubmitCustom(updateData, finalData, "Updated", nextProcess);
    } else {
      handleSubmitCustom(addData, finalData, "Added", nextProcess);
    }
  };

  const deleteData = async (id) => {
    if (id) {
      if (!window.confirm("Are you sure to delete...?")) return false;
      try {
        const deldata = await removeData(id).unwrap();
        if (deldata?.statusCode == 1) {
          await Swal.fire({
            icon: "error",
            title: "Submission error",
            text: deldata?.message || "Something went wrong!",
          });
          return;
        }
        setId("");
        dispatchInvalidate();
        await Swal.fire({ title: "Deleted Successfully", icon: "success" });
        setForm(false);
      } catch (error) {
        await Swal.fire({
          icon: "error",
          title: "Submission error",
          text: error.data?.message || "Something went wrong!",
        });
        setForm(false);
      }
    }
  };

  const handleKeyDown = (event) => {
    let charCode = String.fromCharCode(event.which).toLowerCase();
    if ((event.ctrlKey || event.metaKey) && charCode === "s") {
      event.preventDefault();
      saveData();
    }
  };

  const onNew = () => {
    setId("");
    setReadOnly(false);
    setForm(true);
    setSearchValue("");
    setName("");
    setMaxCapacity("");
    setActive(true);
    setTimeout(() => {
      nameRef.current?.focus();
    }, 100);
  };

  const handleView = (id) => {
    setId(id);
    setForm(true);
    setReadOnly(true);
  };
  const handleEdit = (id) => {
    setId(id);
    setForm(true);
    setReadOnly(false);
  };

  const ACTIVE = (
    <div className="bg-gradient-to-r from-green-200 to-green-500 inline-flex items-center justify-center rounded-full border-2 w-6 border-green-500 shadow-lg text-white hover:scale-110 transition-transform duration-300">
      <Power size={10} />
    </div>
  );
  const INACTIVE = (
    <div className="bg-gradient-to-r from-red-200 to-red-500 inline-flex items-center justify-center rounded-full border-2 w-6 border-red-500 shadow-lg text-white hover:scale-110 transition-transform duration-300">
      <Power size={10} />
    </div>
  );

  const columns = [
    {
      header: "S.No",
      accessor: (item, index) => index + 1,
      className: "font-medium text-gray-900 w-12 text-center",
    },
    {
      header: "Name",
      accessor: (item) => item?.name,
      className: "font-medium text-gray-900 text-left uppercase w-72",
      enableSearch: true,
    },
    {
      header: "Max Capacity",
      accessor: (item) => item?.maxCapacity,
      className: "font-medium text-gray-900 text-center w-40",
      enableSearch: true,
    },
    {
      header: "Status",
      accessor: (item) => (item.active ? ACTIVE : INACTIVE),
      className: "font-medium text-gray-900 text-center uppercase w-16",
    },
  ];

  useEffect(() => {
    if ((form || onSuccess) && nameRef.current) {
      nameRef.current.focus();
    }
  }, [form, onSuccess]);

  const formBody = (
    <div className="flex-1 overflow-auto p-3">
      <div className="grid grid-cols-1 gap-3 h-full">
        <div className="lg:col-span-2 space-y-3">
          <div className="bg-white p-3 rounded-md border border-gray-200 h-full">
            <div className="grid grid-cols-2 gap-3">
              <TextInputNew1
                name="Name"
                type="text"
                value={name}
                setValue={setName}
                required={true}
                readOnly={readOnly}
                ref={nameRef}
              />
              <TextInputNew1
                name="Max Capacity"
                type="number"
                value={maxCapacity}
                setValue={setMaxCapacity}
                required={true}
                readOnly={readOnly}
                onKeyDown={blockNonDigitKeys}
              />
              <div className="mt-3">
                <ToggleButton
                  name="Status"
                  options={statusDropdown}
                  value={active}
                  setActive={setActive}
                  readOnly={readOnly}
                  onKeyDown={handlers.handleToggleKeyDown}
                  ref={toggleButtonRef}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (onSuccess) {
    return (
      <div onKeyDown={handleKeyDown} className="h-full flex flex-col bg-gray-200">
        <div className="border-b py-2 px-4 mx-3 flex mt-4 justify-between items-center sticky top-0 z-10 bg-white">
          <h2 className="text-lg px-2 py-0.5 font-semibold text-gray-800">Add New Style</h2>
          <button
            type="button"
            onClick={() => saveData("close")}
            ref={saveCloseButtonRef}
            onKeyDown={handlers.handleSaveCloseKeyDown(saveData)}
            className="px-3 py-1 hover:bg-blue-600 hover:text-white rounded text-blue-600 border border-blue-600 flex items-center gap-1 text-xs"
          >
            <Check size={14} />
            Save
          </button>
        </div>
        {formBody}
      </div>
    );
  }

  return (
    <MasterPageLayout
      title="Style Master"
      addButtonLabel="Add New Style"
      onAdd={() => {
        onNew();
      }}
      onKeyDown={handleKeyDown}
      titleClassName="text-lg font-bold text-gray-800"
    >
      <ReusableTable
        columns={columns}
        data={allData?.data}
        onView={handleView}
        onEdit={handleEdit}
        onDelete={deleteData}
        itemsPerPage={17}
        enableSearch={true}
      />

      <div>
        {form === true && (
          <Modal
            isOpen={form}
            form={form}
            widthClass={"w-[40%] h-[45%]"}
            onClose={() => {
              setForm(false);
              setId("");
            }}
          >
            <div className="h-full flex flex-col bg-gray-200">
              <div className="border-b py-2 px-4 mx-3 flex mt-4 justify-between items-center sticky top-0 z-10 bg-white">
                <div className="flex items-center gap-2">
                  <h2 className="text-lg px-2 py-0.5 font-semibold text-gray-800">
                    {id ? (!readOnly ? "Edit Style Master" : "Style Master") : "Add New Style"}
                  </h2>
                </div>
                <div className="flex gap-2">
                  <div>
                    {readOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm(false);
                          setSearchValue("");
                          setId("");
                        }}
                        className="px-3 py-1 text-red-600 hover:bg-red-600 hover:text-white border border-red-600 text-xs rounded"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => saveData("close")}
                        ref={saveCloseButtonRef}
                        onKeyDown={handlers.handleSaveCloseKeyDown(saveData)}
                        className="px-3 py-1 hover:bg-blue-600 hover:text-white rounded text-blue-600 border border-blue-600 flex items-center gap-1 text-xs"
                      >
                        <Check size={14} />
                        {id ? "Update" : "Save & close"}
                      </button>
                    )}
                  </div>
                  <div className="flex gap-2">
                    {!readOnly && !id && (
                      <button
                        type="button"
                        onClick={() => saveData("new")}
                        ref={saveNewButtonRef}
                        tabIndex={0}
                        onKeyDown={handlers.handleSaveNewKeyDown(saveData)}
                        className="px-3 py-1 hover:bg-green-600 hover:text-white rounded text-green-600 border border-green-600 flex items-center gap-1 text-xs"
                      >
                        <Check size={14} />
                        Save & New
                      </button>
                    )}
                  </div>
                </div>
              </div>
              {formBody}
            </div>
          </Modal>
        )}
      </div>
    </MasterPageLayout>
  );
}

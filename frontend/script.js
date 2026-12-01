const form = document.getElementById("transaction-form");
const list = document.getElementById("transaction-list");
const totalEl = document.getElementById("total");
const transactions = [];
function render() {
  list.innerHTML = "";
  let total = 0;
  transactions.forEach(function (t) {
    const item = document.createElement("li");
    item.textContent = t.description + " : $" + t.amount + " (" + t.type + ")";
    list.appendChild(item);
    if (t.type === "income") {
      total += t.amount;
    } else {
      total -= t.amount;
    }
  });
  totalEl.textContent = total;
}

form.addEventListener("submit", function (event) {
  event.preventDefault();
  const description = document.getElementById("description").value;
  const amount = Number(document.getElementById("amount").value);
  const type = document.getElementById("type").value;
  transactions.push({ description: description, amount: amount, type: type });
  render();
  form.reset();

});
 